import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileState, RULES, type FileState, type Offer, type Share, type SharedFileList } from '../../shared/shares.ts';
import { Inbox } from '../devices/Inbox.ts';
import type { Devices } from '../devices/Devices.ts';
import type { Link } from '../devices/Link.ts';
import { line } from '../devices/SharedSessions.ts';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import type { Rules } from './Rules.ts';
import { hashOf } from '../lib/hash.ts';

import type { ShareStore } from './ShareStore.ts';
import type { TransferLog } from './TransferLog.ts';
import type { Tray } from './Tray.ts';
import { hasKey, isHarmless, isSteering, partsOf } from './withheld.ts';

export const PAGE = 2000;
export const PART = 256_000;
const MOST_HITS = 100;
const LONGEST_HIT = 200;
const SEARCHED_FILE = 1_000_000;
const SEARCHES_A_MINUTE = 60;
const MINUTE = 60_000;
/** What a device may put here in a day without asking. Beyond that it waits, so it cannot fill the disk. */
export const FREE_A_DAY = { files: 5000, bytes: 500_000_000 };
const DAY = 24 * 3_600_000;
/** Between two parts of a file. */
const PART_WAITS = 60_000;

interface Open {
    key: string;
    data: Buffer;
    hash: string;
    at: number;
}

interface SharedFilesAccess {
    store: ShareStore;
    rules: Rules;
    tray: Tray;
    log: TransferLog;
    data: string;
    /** Something new waits for the person. */
    onWaiting: (deviceName: string) => void;
    onWritten: (deviceName: string, path: string) => void;
    freeADay: { files: number; bytes: number };
}

/** The folders of this computer for the other devices. Every question is checked against what the person has set here. */
export class SharedFiles {
    private readonly devices: Devices;
    private readonly access: SharedFilesAccess;
    private readonly arriving: Inbox;
    private readonly wanted = new Map<string, { deviceId: string; folder: string; path: string; hash: string; by: string }>();
    private readonly open = new Map<string, Open>();
    private readonly searches = new Map<string, number[]>();
    private readonly free = new Map<string, { since: number; files: number; bytes: number }>();

    constructor(devices: Devices, access: SharedFilesAccess) {
        this.devices = devices;
        this.access = access;
        const folder = join(access.data, 'devices/arriving');
        rmSync(folder, { recursive: true, force: true });
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        this.arriving = new Inbox(folder);
        devices.add({
            actions: {
                'share-list': (link) => ({ ...this.offer(link.id) }),
                'share-files': (link, body) => this.files(link, body),
                'share-search': (link, body) => this.search(link, body),
                'share-read': (link, body) => this.read(link, body),
                'share-compare': (link, body) => this.compare(link, body),
                'share-begin': (link, body) => this.begin(link, body),
                'share-part': (link, body) => this.part(link, body),
            },
            // A new connection can be there before the end of the old one is noticed.
            onUp: (link) => this.drop(link.id),
            onDown: (link) => this.drop(link.id),
            onForget: (id) => {
                this.drop(id);
                access.store.forget(id);
                access.tray.forget(id);
            },
        });
    }

    private drop(deviceId: string): void {
        this.arriving.drop(deviceId);
        this.open.delete(deviceId);
        for (const [id, wish] of this.wanted) if (wish.deviceId === deviceId) this.wanted.delete(id);
    }

    /** Names of the folders, never where they lie. */
    private offer(deviceId: string): Offer {
        const { folders, hasRules } = this.access.store.of(deviceId);
        return { hasRules, folders: folders.filter(({ canRead, canWrite }) => canRead || canWrite).map(({ id, folder, canRead, canWrite }) => ({ id, name: basename(folder), canRead, canWrite })) };
    }

    private shareOf(link: Link, body: Fields, need: 'canRead' | 'canWrite'): Share {
        const share = this.access.store.of(link.id).folders.find((entry) => entry.id === body.folder);
        if (!share?.[need]) throw new Error('forbidden');
        return share;
    }

    private isRules(link: Link, body: Fields): boolean {
        if (body.folder !== RULES) return false;
        if (!this.access.store.of(link.id).hasRules) throw new Error('forbidden');
        return true;
    }

    private listOf(link: Link, body: Fields): Promise<SharedFileList> {
        return this.isRules(link, body) ? this.access.rules.list() : this.access.store.folder(this.shareOf(link, body, 'canRead')).list();
    }

    private readFile(link: Link, body: Fields, path: string): Promise<{ data: Buffer; hash: string }> {
        return this.isRules(link, body) ? this.access.rules.read(path) : this.access.store.folder(this.shareOf(link, body, 'canRead')).read(path);
    }

    private placeOf(body: Fields, share?: Share): string {
        return body.folder === RULES ? RULES : basename(share?.folder ?? '');
    }

    private async files(link: Link, body: Fields): Promise<Fields> {
        const { files, withheld } = await this.listOf(link, body);
        const from = Math.max(0, Math.trunc(Number(body.from)) || 0);
        // What stays here because it is private keeps its name to itself as well.
        const held = withheld.map(({ path, reason }) => ({ path: reason === 'private' || reason === 'secret' || reason === 'excluded' ? '' : path, reason }));
        return { files: files.slice(from, from + PAGE), total: files.length, ...(from === 0 ? { withheld: held } : {}) };
    }

    private async search(link: Link, body: Fields): Promise<Fields> {
        const now = Date.now();
        const recent = (this.searches.get(link.id) ?? []).filter((at) => now - at < MINUTE);
        if (recent.length >= SEARCHES_A_MINUTE) throw new Error('many');
        this.searches.set(link.id, [...recent, now]);
        const query = textOf(body.query).trim().slice(0, 200).toLowerCase();
        if (query.length < 2) return { hits: [] };
        const hits = await this.find(link, query);
        // A search shows lines of files, so it is noted like reading them.
        this.access.log.note({ direction: 'out', deviceId: link.id, deviceName: this.devices.nameOf(link.id), by: line(body.by, 200), outcome: 'searched', place: line(query, 200), files: [...new Set(hits.map(({ path }) => path))] });
        return { hits };
    }

    private async find(link: Link, query: string): Promise<{ folder: string; path: string; line: number; text: string }[]> {
        const hits: { folder: string; path: string; line: number; text: string }[] = [];
        for (const share of this.access.store.of(link.id).folders.filter(({ canRead }) => canRead)) {
            const folder = this.access.store.folder(share);
            for (const { path, size } of (await folder.list()).files) {
                if (hits.length >= MOST_HITS) return hits;
                if (path.toLowerCase().includes(query)) hits.push({ folder: share.id, path, line: 0, text: '' });
                if (size > SEARCHED_FILE) continue;
                const data = await folder.read(path).then(({ data: read }) => read, () => undefined);
                if (!data || data.subarray(0, 8000).includes(0)) continue;
                const lines = data.toString('utf8').split('\n');
                for (const [index, text] of lines.entries()) if (hits.length < MOST_HITS && text.toLowerCase().includes(query)) hits.push({ folder: share.id, path, line: index + 1, text: text.trim().slice(0, LONGEST_HIT) });
            }
        }
        return hits;
    }

    /** The first part reads the file and notes it, the others come from that state. */
    private async read(link: Link, body: Fields): Promise<Fields> {
        const [path, from] = [textOf(body.path), Math.max(0, Math.trunc(Number(body.from)) || 0)];
        const key = JSON.stringify([body.folder, path]);
        const last = this.open.get(link.id);
        let current = from > 0 && last?.key === key && Date.now() - last.at < PART_WAITS ? last : undefined;
        if (current) {
            // The permission may be gone since the first part.
            if (!this.isRules(link, body)) this.shareOf(link, body, 'canRead');
        } else {
            if (from > 0) throw new Error('late');
            const { data, hash } = await this.readFile(link, body, path);
            current = { key, data, hash, at: 0 };
            const place = this.placeOf(body, body.folder === RULES ? undefined : this.shareOf(link, body, 'canRead'));
            this.access.log.note({ direction: 'out', deviceId: link.id, deviceName: this.devices.nameOf(link.id), by: line(body.by, 200), outcome: 'read', place, files: [path] });
        }
        const isLast = from + PART >= current.data.length;
        if (isLast) this.open.delete(link.id);
        else this.open.set(link.id, { ...current, at: Date.now() });
        return { data: current.data.subarray(from, from + PART).toString('base64'), size: current.data.length, hash: current.hash };
    }

    /** Whether something would be new, the same or replaced. */
    private async compare(link: Link, body: Fields): Promise<Fields> {
        const folder = this.access.store.folder(this.shareOf(link, body, 'canWrite'));
        const states: (FileState | 'refused')[] = [];
        for (const file of (Array.isArray(body.files) ? body.files : []).slice(0, PAGE)) {
            const [path, hash] = isFields(file) ? [textOf(file.path), textOf(file.hash)] : ['', ''];
            const now = await folder.stateOf(path).catch(() => undefined);
            states.push(now === undefined ? 'refused' : fileState(now, hash));
        }
        return { states };
    }

    private begin(link: Link, body: Fields): Fields {
        const share = this.shareOf(link, body, 'canWrite');
        const path = textOf(body.path);
        // Refuses what never goes over the line, before a single byte is taken.
        this.access.store.folder(share).fullPath(path);
        const id = this.arriving.begin(link.id, partsOf(path)?.at(-1) ?? '', Number(body.size));
        this.wanted.set(id, { deviceId: link.id, folder: share.id, path, hash: textOf(body.hash), by: line(body.by, 200) });
        return { file: id };
    }

    private async part(link: Link, body: Fields): Promise<Fields> {
        const id = textOf(body.file);
        const arrived = this.arriving.add(link.id, id, Buffer.from(textOf(body.data), 'base64'));
        if (arrived === undefined) return {};
        const wish = this.wanted.get(id);
        this.wanted.delete(id);
        const data = readFileSync(arrived);
        rmSync(dirname(arrived), { recursive: true, force: true });
        if (!wish || hashOf(data) !== wish.hash || (await hasKey(data))) throw new Error('refused');
        return { outcome: await this.take(link, this.shareOf(link, { folder: wish.folder }, 'canWrite'), wish, data) };
    }

    /** Counts it right away: several files can arrive at the same time. */
    private hasRoom(deviceId: string, size: number): boolean {
        const last = this.free.get(deviceId);
        const { since, files, bytes } = last && Date.now() - last.since < DAY ? last : { since: Date.now(), files: 0, bytes: 0 };
        if (files >= this.access.freeADay.files || bytes + size > this.access.freeADay.bytes) return false;
        this.free.set(deviceId, { since, files: files + 1, bytes: bytes + size });
        return true;
    }

    private async take(link: Link, share: Share, { path, hash, by }: { path: string; hash: string; by: string }, data: Buffer): Promise<'written' | 'waiting'> {
        const { store, tray, log } = this.access;
        const [folder, deviceName] = [store.folder(share), this.devices.nameOf(link.id)];
        const now = await folder.stateOf(path);
        if (now === hash) return 'written';
        const place = folder.fullPath(path);
        const steers = isSteering(place, data);
        const note = { direction: 'in' as const, deviceId: link.id, deviceName, by, place: share.folder, files: [path] };
        if (store.of(link.id).isFree && now === '' && isHarmless(place, data) && this.hasRoom(link.id, data.length)) {
            await folder.write(path, data, '');
            log.note({ ...note, outcome: 'written' });
            this.access.onWritten(deviceName, path);
            return 'written';
        }
        tray.add({ direction: 'in', deviceId: link.id, deviceName, by, path, place, root: share.folder, hash, isSteering: steers }, data);
        log.note({ ...note, outcome: 'waiting' });
        this.access.onWaiting(deviceName);
        return 'waiting';
    }
}
