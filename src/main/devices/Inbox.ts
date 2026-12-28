import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MOST_FILE_SIZE } from '../../shared/devices.ts';

const MOST_TOGETHER = 500_000_000;
const MOST_AT_ONCE = 4;
const KEPT = 3 * 24 * 3_600_000;
const LONGEST_NAME = 100;
/** Windows opens a device instead of a file for these, with any ending. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

/** The name of a file from another device: never a path, nothing hidden and nothing Windows stumbles over. */
export function safeFileName(name: string): string {
    const last = name.normalize('NFC').split(/[\\/]/).at(-1) ?? '';
    const clean = last.replace(/[^\p{L}\p{N}\p{M} ._()-]/gu, '_').replace(/^[. -]+/, '');
    const ending = /\.[\p{L}\p{N}]{1,10}$/u.exec(clean)?.[0] ?? '';
    const short = clean.slice(0, clean.length - ending.length).slice(0, LONGEST_NAME - ending.length) + ending;
    const whole = short.replace(/[. ]+$/, '') || 'file';
    return RESERVED.test(whole) ? `_${whole}` : whole;
}

interface Arrival {
    deviceId: string;
    folder: string;
    path: string;
    size: number;
    got: number;
}

/** Files other devices put into a session. Each lies in a folder of its own, so none can replace another. */
export class Inbox {
    private readonly folder: string;
    private readonly arrivals = new Map<string, Arrival>();
    private readonly most: number;

    constructor(folder: string, most = MOST_TOGETHER) {
        this.folder = folder;
        this.most = most;
    }

    begin(deviceId: string, name: string, size: number): string {
        const own = [...this.arrivals.values()];
        if (!Number.isInteger(size) || size < 0 || size > MOST_FILE_SIZE) throw new Error('too large');
        if (own.filter((entry) => entry.deviceId === deviceId).length >= MOST_AT_ONCE) throw new Error('too many');
        const expected = own.reduce((sum, entry) => sum + entry.size - entry.got, 0);
        if (this.used() + expected + size > this.most) throw new Error('full');
        const id = randomUUID();
        const folder = join(this.folder, id);
        const path = join(folder, safeFileName(name));
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        writeFileSync(path, '', { mode: 0o600, flag: 'wx' });
        this.arrivals.set(id, { deviceId, folder, path, size, got: 0 });
        return id;
    }

    /** The path as soon as everything is there. */
    add(deviceId: string, id: string, data: Buffer): string | undefined {
        const arrival = this.arrivals.get(id);
        if (arrival?.deviceId !== deviceId) throw new Error('unknown');
        if (arrival.got + data.length > arrival.size || (data.length === 0 && arrival.size > 0)) {
            this.discard(id);
            throw new Error('too large');
        }
        appendFileSync(arrival.path, data);
        arrival.got += data.length;
        if (arrival.got < arrival.size) return undefined;
        this.arrivals.delete(id);
        return arrival.path;
    }

    /** What is only half there from this device is of no use any more. */
    drop(deviceId: string): void {
        for (const [id, arrival] of this.arrivals) if (arrival.deviceId === deviceId) this.discard(id);
    }

    private discard(id: string): void {
        const arrival = this.arrivals.get(id);
        this.arrivals.delete(id);
        if (arrival) rmSync(arrival.folder, { recursive: true, force: true });
    }

    private entries(): string[] {
        try {
            return readdirSync(this.folder);
        } catch {
            return [];
        }
    }

    private used(): number {
        const sizes = this.entries().flatMap((entry) => {
            try {
                return readdirSync(join(this.folder, entry)).map((name) => statSync(join(this.folder, entry, name)).size);
            } catch {
                return [];
            }
        });
        return sizes.reduce((sum, size) => sum + size, 0);
    }

    /** By then Claude has long read them. */
    clean(now = Date.now()): void {
        for (const entry of this.entries()) {
            const path = join(this.folder, entry);
            try {
                if (!this.arrivals.has(entry) && now - statSync(path).mtimeMs > KEPT) rmSync(path, { recursive: true, force: true });
            } catch {
                // In use on Windows, the next round gets it.
            }
        }
    }
}
