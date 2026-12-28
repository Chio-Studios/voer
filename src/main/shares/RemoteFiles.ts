import { MOST_FILE_SIZE } from '../../shared/devices.ts';
import type { FileState, Offer, SharedFile, SharedFileList, Withheld } from '../../shared/shares.ts';
import { SpokenError, t } from '../../texts/index.ts';
import type { Devices } from '../devices/Devices.ts';
import type { Link } from '../devices/Link.ts';
import { amount, line } from '../devices/SharedSessions.ts';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import { hashOf } from '../lib/hash.ts';
import { MOST_FILES } from './SafeFolder.ts';
import { PAGE, PART } from './SharedFiles.ts';
import { hasKey, partsOf } from './withheld.ts';

const REASONS: Withheld[] = ['secret', 'private', 'excluded', 'large', 'link', 'unreadable', 'many'];
const STATES: FileState[] = ['new', 'same', 'different'];
/** Every file is read once to compare it. */
const LIST_TAKES = 120_000;
const HASH = /^[0-9a-f]{64}$/;
const listOf = (value: unknown) => (Array.isArray(value) ? value.filter(isFields) : []);

export interface SearchHitThere {
    folder: string;
    path: string;
    line: number;
    text: string;
}

const readFile = (entry: Fields): SharedFile[] => (partsOf(textOf(entry.path)) && HASH.test(textOf(entry.hash)) ? [{ path: textOf(entry.path), size: amount(entry.size), hash: textOf(entry.hash) }] : []);

/** The shared folders of other devices. A path from there is only taken if it is plain and stays below its folder. */
export class RemoteFiles {
    private readonly devices: Devices;

    constructor(devices: Devices) {
        this.devices = devices;
    }

    private linkTo(deviceId: string): Link {
        const link = this.devices.link(deviceId);
        if (!link) throw new SpokenError(() => t.devices.notConnected);
        return link;
    }

    private async ask(deviceId: string, name: string, body: Fields, takes?: number): Promise<Fields> {
        try {
            return await this.linkTo(deviceId).ask(name, body, takes);
        } catch (error) {
            if (error instanceof SpokenError) throw error;
            // An older version over there does not know folders yet.
            if (error instanceof Error && error.message === 'unknown') throw new SpokenError(() => t.shares.tooOld);
            throw new SpokenError(() => t.shares.refused);
        }
    }

    async offer(deviceId: string): Promise<Offer> {
        const { folders, hasRules } = await this.ask(deviceId, 'share-list', {});
        return { hasRules: hasRules === true, folders: listOf(folders).slice(0, 50).flatMap((entry) => (/^[\w-]{1,80}$/.test(textOf(entry.id)) ? [{ id: textOf(entry.id), name: line(entry.name, 200), canRead: entry.canRead === true, canWrite: entry.canWrite === true }] : [])) };
    }

    async list(deviceId: string, folder: string): Promise<SharedFileList> {
        const files: SharedFile[] = [];
        let withheld: SharedFileList['withheld'] = [];
        for (let from = 0; from < MOST_FILES; from += PAGE) {
            const page = await this.ask(deviceId, 'share-files', { folder, from }, LIST_TAKES);
            files.push(...listOf(page.files).slice(0, PAGE).flatMap(readFile));
            if (from === 0) withheld = listOf(page.withheld).slice(0, 1000).map((entry) => ({ path: line(entry.path, 1000), reason: REASONS.find((known) => known === entry.reason) ?? 'unreadable' }));
            if (from + PAGE >= amount(page.total)) break;
        }
        return { files, withheld };
    }

    async search(deviceId: string, query: string, by = ''): Promise<SearchHitThere[]> {
        const { hits } = await this.ask(deviceId, 'share-search', { query, by }, LIST_TAKES);
        return listOf(hits).slice(0, 100).map((hit) => ({ folder: textOf(hit.folder), path: line(hit.path, 1000), line: amount(hit.line), text: line(hit.text, 200) }));
    }

    /** Another connection has taken the place of this one in the middle of it, then it starts once more on the new one. */
    private async again<T>(deviceId: string, work: () => Promise<T>): Promise<T> {
        const link = this.linkTo(deviceId);
        return work().catch((error: unknown) => {
            const next = this.devices.link(deviceId);
            return next && next !== link ? work() : Promise.reject(error);
        });
    }

    read(deviceId: string, folder: string, path: string, by: string): Promise<Buffer> {
        return this.again(deviceId, () => this.readOnce(deviceId, folder, path, by));
    }

    private async readOnce(deviceId: string, folder: string, path: string, by: string): Promise<Buffer> {
        const parts: Buffer[] = [];
        let [got, size, hash] = [0, 1, ''];
        while (got < size || parts.length === 0) {
            const part = await this.ask(deviceId, 'share-read', { folder, path, from: got, by });
            const data = Buffer.from(textOf(part.data), 'base64');
            [size, hash] = [amount(part.size), textOf(part.hash)];
            if (size > MOST_FILE_SIZE || (data.length === 0 && size > 0)) throw new SpokenError(() => t.shares.refused);
            parts.push(data);
            got += data.length;
        }
        const whole = Buffer.concat(parts);
        // What has changed in the middle would be neither the old nor the new version.
        if (hashOf(whole) !== hash || (await hasKey(whole))) throw new SpokenError(() => t.shares.refused);
        return whole;
    }

    /** In the order of the files. `undefined` is refused over there. */
    async compare(deviceId: string, folder: string, files: SharedFile[]): Promise<(FileState | undefined)[]> {
        const found: (FileState | undefined)[] = [];
        for (let from = 0; from < files.length; from += PAGE) {
            const page = files.slice(from, from + PAGE);
            const { states } = await this.ask(deviceId, 'share-compare', { folder, files: page.map(({ path, hash }) => ({ path, hash })) }, LIST_TAKES);
            found.push(...page.map((_file, index) => STATES.find((known) => Array.isArray(states) && known === states[index])));
        }
        return found;
    }

    /** `waiting`: the person over there has to agree. The same file twice counts once there. */
    send(deviceId: string, folder: string, path: string, data: Buffer, by: string): Promise<'written' | 'waiting'> {
        return this.again(deviceId, () => this.sendOnce(deviceId, folder, path, data, by));
    }

    private async sendOnce(deviceId: string, folder: string, path: string, data: Buffer, by: string): Promise<'written' | 'waiting'> {
        const { file } = await this.ask(deviceId, 'share-begin', { folder, path, size: data.length, hash: hashOf(data), by });
        let answer: Fields = {};
        for (let from = 0; from === 0 || from < data.length; from += PART) answer = await this.ask(deviceId, 'share-part', { file, data: data.subarray(from, from + PART).toString('base64') }, LIST_TAKES);
        if (answer.outcome !== 'written' && answer.outcome !== 'waiting') throw new SpokenError(() => t.shares.refused);
        return answer.outcome;
    }
}
