import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { fileState, RULES, type FolderCheck, type PlannedFile, type SharesState, type TransferPlan, type TransferResult, type TransferWish, type TrayItem, type TrayView, type WithheldFile } from '../../shared/shares.ts';
import { SpokenError, t } from '../../texts/index.ts';
import type { Devices } from '../devices/Devices.ts';
import { run } from '../lib/run.ts';
import type { RemoteFiles } from './RemoteFiles.ts';
import type { Rules } from './Rules.ts';
import { hashOf } from '../lib/hash.ts';
import { realPath, SafeFolder, WithheldError } from './SafeFolder.ts';
import type { ShareStore } from './ShareStore.ts';
import type { Kept, TransferLog } from './TransferLog.ts';
import type { Tray, Waiting } from './Tray.ts';
import { isSteering } from './withheld.ts';

const LONGEST_PATCH = 400_000;

interface DeskParts {
    devices: Devices;
    store: ShareStore;
    rules: Rules;
    tray: Tray;
    log: TransferLog;
    remote: RemoteFiles;
}

/** A place on this computer the person decides about. Private folders are their business then, keys still stay out. */
export const ownFolder = (root: string) => new SafeFolder({ root, includes: [], excludes: [], privateNames: new Set() });
/** Turn the writing direction around or cannot be seen, so a line could look like another one or say more than it shows. Real emojis need some of them and stay whole. */
const HIDDEN = new RegExp(String.raw`(?<emoji>\p{RGI_Emoji})|[\p{Cf}\p{Default_Ignorable_Code_Point}[\p{Cc}--[\n\r\t]]]`, 'gv');
const shownCharacter = (found: string, emoji?: string) => emoji ?? `⟨U+${(found.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}⟩`;
const isText = (data: Buffer) => !data.subarray(0, 8000).includes(0);

/** What the person does with files between the devices. Nothing here is reachable for Claude or for another device. */
export class ShareDesk {
    private readonly parts: DeskParts;

    constructor(parts: DeskParts) {
        this.parts = parts;
    }

    async state(): Promise<SharesState> {
        const { store, tray, log } = this.parts;
        return { shares: store.devices, tray: await Promise.all(tray.items.map((item) => this.shown(item))), log: log.shown };
    }

    private async shown({ root, hash, ...item }: Waiting): Promise<TrayItem> {
        if (item.direction === 'out') return item;
        const now = await ownFolder(root).stateOf(item.path).catch(() => undefined);
        return { ...item, state: now === undefined ? 'different' : fileState(now, hash) };
    }

    check(folder: string): Promise<FolderCheck> {
        return this.parts.store.check(folder);
    }

    /** What would happen, before anything does. */
    async plan(wish: TransferWish): Promise<TransferPlan> {
        const { remote } = this.parts;
        if (wish.direction === 'out') {
            const { folder, only } = this.source(wish.deviceId, wish.source);
            const list = only ? await this.single(folder, only) : await folder.list();
            const states = await remote.compare(wish.deviceId, wish.folder, list.files);
            const files = list.files.flatMap((file, index): PlannedFile[] => (states[index] ? [{ ...file, state: states[index], isSteering: isSteering(file.path) }] : []));
            const refused = list.files.filter((_file, index) => !states[index]).map(({ path }): WithheldFile => ({ path, reason: 'excluded' }));
            return { files, withheld: [...list.withheld, ...refused] };
        }
        const { files, withheld } = await remote.list(wish.deviceId, wish.folder);
        const planned: PlannedFile[] = [];
        for (const file of files) {
            const place = this.target(wish, file.path);
            const now = await ownFolder(place.root).stateOf(place.path).catch(() => undefined);
            if (now === undefined) withheld.push({ path: file.path, reason: 'unreadable' });
            else planned.push({ ...file, state: fileState(now, file.hash), isSteering: wish.folder === RULES || isSteering(join(place.root, place.path)) });
        }
        return { files: planned, withheld };
    }

    private async single(folder: SafeFolder, only: string): Promise<{ files: Awaited<ReturnType<SafeFolder['list']>>['files']; withheld: WithheldFile[] }> {
        try {
            return { files: [await folder.describe(only)], withheld: [] };
        } catch (error) {
            return { files: [], withheld: [{ path: only, reason: error instanceof WithheldError ? error.reason : 'unreadable' }] };
        }
    }

    /** Below a shared folder its rules apply, everything private somewhere else stays here. */
    private source(deviceId: string, chosen: string): { folder: SafeFolder; only?: string } {
        const { store } = this.parts;
        const real = realPath(chosen);
        const isFile = statSync(real).isFile();
        const root = isFile ? dirname(real) : store.checkedFolder(real);
        const share = store.of(deviceId).folders.find((entry) => entry.canRead && entry.folder === root);
        return { folder: store.folder(share ?? { folder: root, includes: [], excludes: [] }), ...(isFile ? { only: basename(real) } : {}) };
    }

    private target(wish: Extract<TransferWish, { direction: 'in' }>, path: string): { root: string; path: string } {
        return wish.folder === RULES ? this.parts.rules.targetOf(path) : { root: this.parts.store.checkedFolder(wish.target), path };
    }

    /** Sends what was chosen, or brings it into the tray, where the person decides with the diff in front of them. */
    async transfer(wish: TransferWish, paths: string[]): Promise<TransferResult> {
        const result: TransferResult = { written: 0, waiting: 0, failed: [] };
        for (const path of paths) {
            try {
                if (wish.direction === 'in') {
                    await this.fetch(wish.deviceId, wish.folder, path, this.target(wish, path), '');
                    result.waiting++;
                } else {
                    const { data } = await this.source(wish.deviceId, wish.source).folder.read(path);
                    result[await this.send(wish.deviceId, wish.folder, path, data, '')]++;
                }
            } catch (error) {
                result.failed.push({ path, reason: error instanceof WithheldError ? error.reason : 'unreadable' });
                if (!this.parts.devices.link(wish.deviceId)) throw new SpokenError(() => t.devices.notConnected);
            }
        }
        return result;
    }

    async fetch(deviceId: string, folder: string, path: string, target: { root: string; path: string }, by: string): Promise<Waiting> {
        const { remote, tray, log, devices } = this.parts;
        const place = ownFolder(target.root).fullPath(target.path);
        const data = await remote.read(deviceId, folder, path, by);
        const deviceName = devices.nameOf(deviceId);
        const item = tray.add({ direction: 'in', deviceId, deviceName, by, path: target.path, place, root: target.root, hash: hashOf(data), isSteering: folder === RULES || isSteering(place, data) }, data);
        log.note({ direction: 'in', deviceId, deviceName, by, outcome: 'waiting', place: target.root, files: [target.path] });
        return item;
    }

    async send(deviceId: string, folder: string, path: string, data: Buffer, by: string): Promise<'written' | 'waiting'> {
        const { remote, log, devices } = this.parts;
        const name = (await remote.offer(deviceId)).folders.find(({ id }) => id === folder)?.name ?? '';
        const outcome = await remote.send(deviceId, folder, path, data, by);
        log.note({ direction: 'out', deviceId, deviceName: devices.nameOf(deviceId), by, outcome: 'sent', place: name, files: [path] });
        return outcome;
    }

    /* The tray */

    async view(id: string): Promise<TrayView> {
        const { tray } = this.parts;
        const item = tray.find(id);
        const next = tray.read(id);
        const base = item.direction === 'in' ? await ownFolder(item.root).stateOf(item.path).catch((error: unknown) => Promise.reject(this.said(error))) : '';
        const before = base === '' ? Buffer.alloc(0) : (await ownFolder(item.root).content(item.path));
        const isBinary = !isText(next) || !isText(before);
        const patch = isBinary ? '' : await this.patch(before, next);
        const isCut = patch.length > LONGEST_PATCH;
        return { base, patch: patch.slice(0, LONGEST_PATCH).replace(HIDDEN, shownCharacter), isBinary, isCut, isBlocked: item.isSteering && (isBinary || isCut) };
    }

    private said(error: unknown): unknown {
        return error instanceof WithheldError ? new SpokenError(() => t.shares.notThere(t.shares.reasons[error.reason])) : error;
    }

    private async patch(before: Buffer, next: Buffer): Promise<string> {
        const folder = mkdtempSync(join(tmpdir(), 'voer-diff-'));
        try {
            writeFileSync(join(folder, 'before'), before, { mode: 0o600 });
            writeFileSync(join(folder, 'next'), next, { mode: 0o600 });
            return await run('git', ['diff', '--no-index', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U4', '--', 'before', 'next'], { cwd: folder, accept: [1] });
        } finally {
            rmSync(folder, { recursive: true, force: true });
        }
    }

    /** `base` is what the person has seen. If the file has changed since, they have to look again. */
    async accept(id: string, base: string): Promise<void> {
        const { tray, log } = this.parts;
        const item = tray.find(id);
        if ((await this.view(id)).isBlocked) throw new SpokenError(() => t.shares.blocked);
        const data = tray.read(id);
        const { deviceId, deviceName, by, root, path } = item;
        if (item.direction === 'out') {
            await this.send(deviceId, root, path, data, by);
            return tray.remove(id);
        }
        const kept = await this.replace(root, path, data, base);
        log.note({ direction: 'in', deviceId, deviceName, by, outcome: 'accepted', place: root, files: [path] }, kept);
        tray.remove(id);
    }

    /** The old version is safe before anything takes its place. */
    private async replace(root: string, path: string, data: Buffer, base: string): Promise<Kept | undefined> {
        const { log } = this.parts;
        const folder = ownFolder(root);
        try {
            const before = base === '' ? undefined : await folder.content(path);
            if (before && hashOf(before) !== base) throw new Error('changed');
            const backup = before && log.keepOld(before);
            try {
                await folder.write(path, data, base);
            } catch (error) {
                if (backup) log.dropOld(backup);
                throw error;
            }
            return backup ? { backup, root, path, written: hashOf(data) } : undefined;
        } catch (error) {
            const { message } = error instanceof Error ? error : new Error(String(error));
            if (error instanceof WithheldError) throw this.said(error);
            throw new SpokenError(() => (message === 'changed' ? t.shares.changed : t.shares.notWritten(message)));
        }
    }

    discard(id: string): void {
        const { tray, log } = this.parts;
        const { direction, deviceId, deviceName, by, path, place, root } = tray.find(id);
        log.note({ direction, deviceId, deviceName, by, outcome: 'discarded', place: direction === 'in' ? root : place, files: [path] });
        tray.remove(id);
    }

    /** Puts the old version back, unless somebody has worked on the file since. */
    async restore(id: string): Promise<void> {
        const { log } = this.parts;
        const { entry, data, root, path, written } = log.backup(id);
        const kept = await this.replace(root, path, data, written);
        const { direction, deviceId, deviceName, by } = entry;
        log.note({ direction, deviceId, deviceName, by, outcome: 'restored', place: root, files: [path] }, kept);
    }
}

export const isInside = (path: string, folder: string) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
