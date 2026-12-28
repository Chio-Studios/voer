import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrayItem } from '../../shared/shares.ts';
import { SpokenError, t } from '../../texts/index.ts';
import { isFields } from '../lib/fields.ts';
import { throttle } from '../lib/throttle.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

const MOST = 5000;
/** Thousands of files can come in one go. */
const SAVED_EVERY = 300;
const MOST_TOGETHER = 500_000_000;

/** `root`: the real folder here for `in`, the id of the folder there for `out`. */
export type Waiting = Omit<TrayItem, 'state'> & { root: string; hash: string };

const isWaiting = (value: unknown): value is Waiting => isFields(value) && typeof value.id === 'string' && /^[\w-]{36}$/.test(value.id) && (value.direction === 'in' || value.direction === 'out') && ['deviceId', 'deviceName', 'by', 'path', 'place', 'root', 'hash'].every((key) => typeof value[key] === 'string') && typeof value.size === 'number' && typeof value.at === 'number';

/** Files that wait for the person. They lie in the folder of the app, where nothing reads them. */
export class Tray {
    items: Waiting[];
    private readonly folder: string;
    private readonly onChange: () => void;
    private readonly save: () => void;

    constructor(data: string, onChange: () => void) {
        this.folder = join(data, 'devices/tray');
        this.onChange = onChange;
        this.save = throttle(() => writeJson(join(this.folder, 'items.json'), this.items), SAVED_EVERY);
        const saved = readJson(join(this.folder, 'items.json'));
        this.items = Array.isArray(saved) ? saved.filter(isWaiting) : [];
        const known = new Set(this.items.map(({ id }) => id));
        try {
            for (const name of readdirSync(this.folder)) if (name !== 'items.json' && !known.has(name)) rmSync(join(this.folder, name), { recursive: true, force: true });
        } catch {
            // Nothing has ever come.
        }
    }

    /** The same file for the same place again replaces the older one. */
    add(item: Omit<Waiting, 'id' | 'at' | 'size'>, data: Buffer): Waiting {
        const isSame = (entry: Waiting) => entry.deviceId === item.deviceId && entry.direction === item.direction && entry.root === item.root && entry.path === item.path;
        const others = this.items.filter((entry) => !isSame(entry));
        const own = others.filter(({ deviceId }) => deviceId === item.deviceId);
        if (own.length >= MOST || own.reduce((sum, { size }) => sum + size, data.length) > MOST_TOGETHER) throw new Error('full');
        const made: Waiting = { ...item, id: randomUUID(), at: Date.now(), size: data.length };
        mkdirSync(this.folder, { recursive: true, mode: 0o700 });
        writeFileSync(join(this.folder, made.id), data, { mode: 0o600 });
        for (const old of this.items.filter(isSame)) rmSync(join(this.folder, old.id), { force: true });
        this.items = [made, ...others];
        this.keep();
        return made;
    }

    find(id: string): Waiting {
        const found = this.items.find((entry) => entry.id === id);
        if (!found) throw new SpokenError(() => t.shares.noLonger);
        return found;
    }

    read(id: string): Buffer {
        return readFileSync(join(this.folder, this.find(id).id));
    }

    remove(id: string): void {
        this.items = this.items.filter((entry) => entry.id !== id);
        rmSync(join(this.folder, id), { force: true });
        this.keep();
    }

    forget(deviceId: string): void {
        for (const { id } of this.items.filter((entry) => entry.deviceId === deviceId)) this.remove(id);
    }

    private keep(): void {
        this.save();
        this.onChange();
    }
}
