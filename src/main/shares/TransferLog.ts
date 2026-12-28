import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransferEntry } from '../../shared/shares.ts';
import { SpokenError, t } from '../../texts/index.ts';
import { isFields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

/** Per device, so that none can push out what another one did. */
const MOST = 300;
const MOST_NAMES = 5000;
const TOGETHER = 60_000;
const KEPT = 30 * 24 * 3_600_000;

/** Enough to put a file back to where it was. */
interface Kept {
    root: string;
    path: string;
    /** What was put in its place. */
    written: string;
}

type Saved = TransferEntry & { kept?: Kept };

const isEntry = (value: unknown): value is Saved => isFields(value) && typeof value.id === 'string' && typeof value.at === 'number' && typeof value.deviceId === 'string' && typeof value.deviceName === 'string' && typeof value.place === 'string' && typeof value.by === 'string' && Array.isArray(value.files);

/** What went where, on both devices, and the old versions of what was replaced. */
export class TransferLog {
    private entries: Saved[];
    private readonly folder: string;
    private readonly onChange: () => void;

    constructor(data: string, onChange: () => void) {
        this.folder = join(data, 'devices');
        this.onChange = onChange;
        const saved = readJson(join(this.folder, 'transfers.json'));
        this.entries = Array.isArray(saved) ? saved.filter(isEntry) : [];
        this.clean();
    }

    get shown(): TransferEntry[] {
        return this.entries.map(({ kept: _kept, ...entry }) => entry);
    }

    /** Many files in one go become one entry. */
    note(entry: Omit<TransferEntry, 'id' | 'at' | 'hasBackup'>, before?: { data: Buffer } & Kept): void {
        const now = Date.now();
        const last = this.entries.find((known) => known.deviceId === entry.deviceId && known.direction === entry.direction);
        const isMore = !before && last && !last.kept && now - last.at < TOGETHER && last.outcome === entry.outcome && last.by === entry.by && last.place === entry.place && last.files.length < MOST_NAMES;
        if (isMore) {
            const files = [...new Set([...last.files, ...entry.files])];
            this.entries = [{ ...last, at: now, files }, ...this.entries.filter((known) => known !== last)];
        } else {
            const id = randomUUID();
            if (before) {
                mkdirSync(join(this.folder, 'replaced'), { recursive: true, mode: 0o700 });
                writeFileSync(join(this.folder, 'replaced', id), before.data, { mode: 0o600 });
            }
            this.entries = [{ ...entry, id, at: now, ...(before ? { hasBackup: true, kept: { root: before.root, path: before.path, written: before.written } } : {}) }, ...this.entries];
        }
        const own = this.entries.filter(({ deviceId }) => deviceId === entry.deviceId);
        for (const old of own.slice(MOST)) this.drop(old);
        this.keep();
    }

    /** The old version and where it belongs. */
    backup(id: string): { entry: TransferEntry; data: Buffer } & Kept {
        const entry = this.entries.find((known) => known.id === id);
        if (!entry?.kept) throw new SpokenError(() => t.shares.noLonger);
        return { entry, data: readFileSync(join(this.folder, 'replaced', id)), ...entry.kept };
    }

    private drop(old: Saved): void {
        this.entries = this.entries.filter((entry) => entry !== old);
        rmSync(join(this.folder, 'replaced', old.id), { force: true });
    }

    clean(now = Date.now()): void {
        this.entries = this.entries.map((entry) => {
            if (!entry.kept || now - entry.at < KEPT) return entry;
            const { kept: _kept, hasBackup: _has, ...rest } = entry;
            return rest;
        });
        const needed = new Set(this.entries.filter(({ kept }) => kept).map(({ id }) => id));
        try {
            for (const name of readdirSync(join(this.folder, 'replaced'))) if (!needed.has(name)) rmSync(join(this.folder, 'replaced', name), { force: true });
        } catch {
            // Nothing was ever replaced.
        }
    }

    private keep(): void {
        try {
            writeJson(join(this.folder, 'transfers.json'), this.entries);
        } catch {
            // Still visible until the next start, and the next entry tries again.
        }
        this.onChange();
    }
}
