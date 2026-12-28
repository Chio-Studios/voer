import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import type { DeviceShares, FolderCheck, Share } from '../../shared/shares.ts';
import { t } from '../../texts/index.ts';
import { isFields, textOf } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { realPath, SafeFolder } from './SafeFolder.ts';
import { isNever, privateNames } from './withheld.ts';

const NOTHING: DeviceShares = { folders: [], hasRules: false, isFree: false };
const MOST_FOLDERS = 50;
const wordsOf = (value: unknown) => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);

function readShare(value: unknown): Share[] {
    if (!isFields(value) || !textOf(value.id) || !textOf(value.folder)) return [];
    return [{ id: textOf(value.id), folder: textOf(value.folder), canRead: value.canRead === true, canWrite: value.canWrite === true, includes: wordsOf(value.includes), excludes: wordsOf(value.excludes) }];
}

/** Which folders each device may use. Only the person changes that, and only on this computer. */
export class ShareStore {
    readonly devices: Record<string, DeviceShares> = {};
    private readonly path: string;
    private readonly data: string;
    private readonly hidden: () => string[];

    constructor(data: string, hidden: () => string[]) {
        this.data = data;
        this.path = join(data, 'devices/shares.json');
        this.hidden = hidden;
        const saved = readJson(this.path);
        for (const [id, value] of Object.entries(isFields(saved) ? saved : {})) if (isFields(value)) this.devices[id] = { folders: Array.isArray(value.folders) ? value.folders.flatMap(readShare) : [], hasRules: value.hasRules === true, isFree: value.isFree === true };
    }

    of(deviceId: string): DeviceShares {
        return this.devices[deviceId] ?? NOTHING;
    }

    folder(share: Pick<Share, 'folder' | 'includes' | 'excludes'>): SafeFolder {
        return new SafeFolder({ root: share.folder, includes: share.includes, excludes: share.excludes, privateNames: privateNames(this.hidden()) });
    }

    /** The real folder, unless far too much would be shared with it. */
    checkedFolder(folder: string): string {
        let real = '';
        try {
            real = realPath(folder);
        } catch {
            throw new Error(t.shares.noFolder);
        }
        const [home, data] = [realPath(homedir()), realPath(this.data)];
        const isAbove = (path: string) => path === real || path.startsWith(real.endsWith(sep) ? real : real + sep);
        const inside = real.startsWith(home + sep) ? real.slice(home.length + 1).split(sep) : [];
        const isSystem = inside[0] === 'Library' || inside[0] === 'AppData';
        if (isNever(real.split(sep).filter(Boolean))) throw new Error(t.shares.neverShared);
        if (isAbove(home) || isAbove(data) || real.startsWith(data + sep) || isSystem) throw new Error(t.shares.tooMuch);
        return real;
    }

    async check(folder: string): Promise<FolderCheck> {
        const real = this.checkedFolder(folder);
        const { files, withheld } = await this.folder({ folder: real, includes: [], excludes: [] }).list();
        const isWhole = withheld.length > 0 && files.length === 0 && (await this.folder({ folder: real, includes: [''], excludes: [] }).list()).files.length > 0;
        return { folder: real, files: files.length, private: isWhole ? [''] : withheld.filter(({ reason }) => reason === 'private').map(({ path }) => path), withheld: withheld.filter(({ reason }) => reason !== 'private') };
    }

    put(deviceId: string, share: Omit<Share, 'id'> & { id?: string }): void {
        const folder = this.checkedFolder(share.folder);
        const own = this.of(deviceId);
        const others = own.folders.filter((entry) => entry.id !== share.id && entry.folder !== folder);
        if (others.length >= MOST_FOLDERS) throw new Error(t.shares.tooMuch);
        const id = own.folders.find((entry) => entry.id === share.id)?.id ?? randomUUID();
        this.save(deviceId, { ...own, folders: [...others, { id, folder, canRead: share.canRead, canWrite: share.canWrite, includes: share.includes, excludes: share.excludes }] });
    }

    remove(deviceId: string, id: string): void {
        const own = this.of(deviceId);
        this.save(deviceId, { ...own, folders: own.folders.filter((entry) => entry.id !== id) });
    }

    set(deviceId: string, part: Partial<Pick<DeviceShares, 'hasRules' | 'isFree'>>): void {
        this.save(deviceId, { ...this.of(deviceId), ...part });
    }

    forget(deviceId: string): void {
        if (!this.devices[deviceId]) return;
        delete this.devices[deviceId];
        this.keep();
    }

    private save(deviceId: string, shares: DeviceShares): void {
        this.devices[deviceId] = shares;
        this.keep();
    }

    private keep(): void {
        writeJson(this.path, this.devices);
    }
}
