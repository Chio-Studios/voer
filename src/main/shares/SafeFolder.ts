import { randomUUID } from 'node:crypto';
import { constants, existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { lstat, open, readdir } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { MOST_FILE_SIZE } from '../../shared/devices.ts';
import type { SharedFile, SharedFileList, Withheld, WithheldFile } from '../../shared/shares.ts';
import { hashOf } from '../lib/hash.ts';
import { isFields } from '../lib/fields.ts';
import { hasKey, isExcluded, isNever, partsOf, privatePart } from './withheld.ts';

export const MOST_FILES = 5000;
export const MOST_TOGETHER = 500_000_000;
const MOST_WITHHELD = 500;
/** Belongs to the system, nobody misses it. */
const NOISE = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

export interface FolderRules {
    /** The real path. */
    root: string;
    includes: string[];
    excludes: string[];
    privateNames: Set<string>;
}

/** On macOS the system keeps `/var` and `/tmp` in a folder that happens to be called `private`. */
const ownParts = (root: string) => root.replace(/^\/private\/(?=var\/|tmp\/)/, '/').split(sep).filter(Boolean);

export const realPath = (path: string) => realpathSync.native(path);

export class WithheldError extends Error {
    readonly reason: Withheld;

    constructor(reason: Withheld) {
        super(reason);
        this.reason = reason;
    }
}

const known = new Map<string, { mark: string; hash: string; hasKey: boolean }>();

/**
 * A folder of this computer as another device gets to see it. Links are never followed, neither below the folder nor to it,
 * and what is held back is decided again for every single file.
 */
export class SafeFolder {
    private readonly rules: FolderRules;

    constructor(rules: FolderRules) {
        this.rules = rules;
    }

    /** Why this path stays here. `undefined` if nothing speaks against it. */
    private refusal(parts: string[]): Withheld | undefined {
        const { root, includes, excludes, privateNames } = this.rules;
        // The folder itself can already be one that never goes across.
        if (isNever(parts) || isNever(ownParts(root))) return 'secret';
        // The folder itself can be a private one, or lie in one.
        if (privatePart(ownParts(root), privateNames) !== undefined && !includes.includes('')) return 'private';
        for (let from = 0; from < parts.length; from++) {
            const inside = privatePart(parts.slice(from), privateNames);
            if (inside === undefined) break;
            const place = [...parts.slice(0, from), inside].join('/');
            if (!includes.includes(place)) return 'private';
            from += inside.split('/').length - 1;
        }
        return isExcluded(parts, excludes) ? 'excluded' : undefined;
    }

    /** The full path, only if no link leads there. */
    private place(path: string): string {
        const { root } = this.rules;
        const parts = partsOf(path);
        if (!parts) throw new WithheldError('unreadable');
        const reason = this.refusal(parts);
        if (reason) throw new WithheldError(reason);
        if (!existsSync(root) || realPath(root) !== root) throw new WithheldError('unreadable');
        return join(root, ...parts);
    }

    async read(path: string): Promise<{ data: Buffer; hash: string }> {
        const full = this.place(path);
        const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => Promise.reject(new WithheldError('unreadable')));
        try {
            const { size } = await this.checked(full, await file.stat());
            if (size > MOST_FILE_SIZE) throw new WithheldError('large');
            const data = await file.readFile();
            if (await hasKey(data)) throw new WithheldError('secret');
            return { data, hash: hashOf(data) };
        } finally {
            await file.close();
        }
    }

    /** What was opened is what lies at this path, and no part of the way is a link. */
    private async checked<T extends { isFile: () => boolean; ino: number; dev: number }>(full: string, opened: T): Promise<T> {
        const seen = await lstat(full);
        if (!opened.isFile() || seen.ino !== opened.ino || seen.dev !== opened.dev || realPath(full) !== full) throw new WithheldError('link');
        return opened;
    }

    async list(): Promise<SharedFileList> {
        const [files, withheld]: [SharedFile[], WithheldFile[]] = [[], []];
        const hold = (path: string, reason: Withheld) => void (withheld.length < MOST_WITHHELD && withheld.push({ path, reason }));
        let together = 0;
        const walk = async (parts: string[]): Promise<void> => {
            const entries = await readdir(join(this.rules.root, ...parts), { withFileTypes: true }).catch(() => []);
            for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
                if (NOISE.has(entry.name)) continue;
                const inside = [...parts, entry.name];
                const path = inside.join('/');
                const reason = partsOf(path) ? this.refusal(inside) : 'unreadable';
                if (reason) hold(path, reason);
                else if (entry.isSymbolicLink()) hold(path, 'link');
                else if (entry.isDirectory()) await walk(inside);
                else if (files.length >= MOST_FILES) return hold(parts.join('/') || '.', 'many');
                else {
                    const found = await this.describe(path).catch((error: unknown) => (error instanceof WithheldError ? error.reason : 'unreadable'));
                    if (typeof found === 'string') hold(path, found);
                    else if (together + found.size > MOST_TOGETHER) hold(path, 'large');
                    else {
                        together += found.size;
                        files.push(found);
                    }
                }
            }
        };
        if (existsSync(this.rules.root) && realPath(this.rules.root) === this.rules.root) await walk([]);
        return { files, withheld };
    }

    /** Reads a file only if it has changed since the last time. */
    async describe(path: string): Promise<SharedFile> {
        const full = this.place(path);
        const { size, mtimeMs, ino } = await lstat(full);
        if (size > MOST_FILE_SIZE) throw new WithheldError('large');
        const mark = `${size} ${mtimeMs} ${ino}`;
        const last = known.get(full);
        if (last?.mark === mark) {
            if (last.hasKey) throw new WithheldError('secret');
            return { path, size, hash: last.hash };
        }
        const read = await this.read(path).catch((error: unknown) => {
            if (error instanceof WithheldError && error.reason === 'secret') known.set(full, { mark, hash: '', hasKey: true });
            throw error;
        });
        known.set(full, { mark, hash: read.hash, hasKey: false });
        return { path, size: read.data.length, hash: read.hash };
    }

    /** What lies there now, whether it may leave or not. Empty if there is nothing. Something larger than can ever come is not read. */
    async stateOf(path: string): Promise<string> {
        const full = this.place(path);
        if (!lstatSync(full, { throwIfNoEntry: false })) return '';
        const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        try {
            const { size } = await this.checked(full, await file.stat());
            if (size > MOST_FILE_SIZE) throw new WithheldError('large');
            return hashOf(await file.readFile());
        } finally {
            await file.close();
        }
    }

    /** The content for the person here, whatever is in it. */
    async content(path: string): Promise<Buffer> {
        const full = this.place(path);
        if (realPath(full) !== full) throw new WithheldError('link');
        return this.contentOf(full);
    }

    fullPath(path: string): string {
        return this.place(path);
    }

    /** `base`: what has to lie there, empty for nothing. Returns the old content. */
    async write(path: string, data: Buffer, base: string): Promise<Buffer | undefined> {
        const full = this.place(path);
        this.makeFolders(path);
        if ((await this.stateOf(path)) !== base) throw new Error('changed');
        if (base === '') {
            // Fails if something has appeared there in the meantime.
            try {
                writeFileSync(full, data, { flag: 'wx', mode: 0o644 });
            } catch (error) {
                throw isFields(error) && error.code === 'EEXIST' ? new Error('changed') : error;
            }
            return undefined;
        }
        const before = await this.contentOf(full);
        const fresh = join(dirname(full), `.voer-${randomUUID().slice(0, 8)}.tmp`);
        writeFileSync(fresh, data, { flag: 'wx', mode: statSync(full).mode & 0o777 });
        try {
            renameSync(fresh, full);
        } catch (error) {
            rmSync(fresh, { force: true });
            throw error;
        }
        return before;
    }

    private async contentOf(full: string): Promise<Buffer> {
        const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        try {
            return await file.readFile();
        } finally {
            await file.close();
        }
    }

    private makeFolders(path: string): void {
        let place = this.rules.root;
        for (const part of path.split('/').slice(0, -1)) {
            place = join(place, part);
            const seen = lstatSync(place, { throwIfNoEntry: false });
            if (!seen) mkdirSync(place);
            else if (!seen.isDirectory()) throw new WithheldError('link');
        }
        if (realPath(place) !== place) throw new WithheldError('link');
    }
}
