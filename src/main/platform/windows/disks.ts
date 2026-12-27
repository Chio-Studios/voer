import { statfs } from 'node:fs/promises';
import { homedir } from 'node:os';
import { win32 } from 'node:path';
import type { Disk } from '../../../shared/system.ts';
import { isFields, textOf } from '../../lib/fields.ts';
import { ask } from './helper.ts';

const FRESH = 20_000;

/** Fixed drives, the one with `folder` first. Without a size there is nothing in it, for example in a card reader. */
export function readDisks(answer: unknown[], folder: string): Disk[] {
    const own = win32.parse(folder).root.slice(0, 2).toUpperCase();
    return answer
        .filter(isFields)
        .map((entry) => ({ name: textOf(entry.name).toUpperCase(), free: Number(entry.free) || 0, total: Number(entry.total) || 0 }))
        .filter(({ name, total }) => name !== '' && total > 0)
        .sort((a, b) => Number(b.name === own) - Number(a.name === own) || a.name.localeCompare(b.name));
}

let latest: Promise<unknown[]> | undefined;
let askedAt = 0;

export function fixedDrives(): Promise<unknown[]> {
    if (latest && Date.now() - askedAt < FRESH) return latest;
    askedAt = Date.now();
    latest = ask('drives');
    latest.catch(() => (latest = undefined));
    return latest;
}

export async function disks(folder: string): Promise<Disk[]> {
    const found = readDisks(await fixedDrives().catch(() => []), folder);
    if (found.length > 0) return found;
    const { bavail, blocks, bsize } = await statfs(folder);
    return [{ name: win32.parse(folder).root.slice(0, 2).toUpperCase(), free: bavail * bsize, total: blocks * bsize }];
}

export async function otherRoots(): Promise<string[]> {
    const [, ...others] = readDisks(await fixedDrives().catch(() => []), homedir());
    return others.map(({ name }) => `${name}\\`);
}
