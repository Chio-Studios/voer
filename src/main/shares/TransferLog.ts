import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransferEntry } from '../../shared/shares.ts';
import { SpokenError, t } from '../../texts/index.ts';
import { isFields } from '../lib/fields.ts';
import { throttle } from '../lib/throttle.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

/** Per device, so that none can push out what another one did. */
const MOST = 300;
const MOST_NAMES = 5000;
const SAVED_EVERY = 300;
const TOGETHER = 60_000;
const KEPT = 30 * 24 * 3_600_000;

/** Enough to put a file back to where it was. */
export interface Kept {
    /** Its name in the folder of old versions. */
    backup: string;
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
    private readonly save = throttle(() => this.write(), SAVED_EVERY);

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
    note(entry: Omit<TransferEntry, 'id' | 'at' | 'hasBackup'>, kept?: Kept): void {
        const now = Date.now();
        const last = this.entries.find((known) => known.deviceId === entry.deviceId && known.direction === entry.direction);
        const isMore = !kept && last && !last.kept && now - last.at < TOGETHER && last.outcome === entry.outcome && last.by === entry.by && last.place === entry.place && last.files.length < MOST_NAMES;
        if (isMore) {
            const files = [...new Set([...last.files, ...entry.files])];
            this.entries = [{ ...last, at: now, files }, ...this.entries.filter((known) => known !== last)];
        } else {
            this.entries = [{ ...entry, id: randomUUID(), at: now, ...(kept ? { hasBackup: true, kept } : {}) }, ...this.entries];
        }
        // An old version is promised for its time, whatever else happens until then.
        const own = this.entries.filter(({ deviceId, kept: hasOld }) => deviceId === entry.deviceId && !hasOld);
        const tooOld = new Set(own.slice(MOST));
        this.entries = this.entries.filter((known) => !tooOld.has(known));
        // Without its entry an old version would be cleared away at the next start.
        if (kept) this.write();
        else this.save();
        this.onChange();
    }

    /** The old version and where it belongs. */
    backup(id: string): { entry: TransferEntry; data: Buffer } & Kept {
        const entry = this.entries.find((known) => known.id === id);
        if (!entry?.kept) throw new SpokenError(() => t.shares.noLonger);
        return { entry, data: readFileSync(join(this.folder, 'replaced', entry.kept.backup)), ...entry.kept };
    }

    /** Throws if there is no room, then nothing may be replaced. */
    keepOld(data: Buffer): string {
        const name = randomUUID();
        mkdirSync(join(this.folder, 'replaced'), { recursive: true, mode: 0o700 });
        writeFileSync(join(this.folder, 'replaced', name), data, { mode: 0o600, flush: true });
        return name;
    }

    dropOld(name: string): void {
        rmSync(join(this.folder, 'replaced', name), { force: true });
    }

    clean(now = Date.now()): void {
        this.entries = this.entries.map((entry) => {
            if (!entry.kept || now - entry.at < KEPT) return entry;
            const { kept: _kept, hasBackup: _has, ...rest } = entry;
            return rest;
        });
        const needed = new Set(this.entries.flatMap(({ kept }) => (kept ? [kept.backup] : [])));
        try {
            for (const name of readdirSync(join(this.folder, 'replaced'))) if (!needed.has(name)) this.dropOld(name);
        } catch {
            // Nothing was ever replaced.
        }
    }

    private write(): void {
        try {
            writeJson(join(this.folder, 'transfers.json'), this.entries);
        } catch {
            // Still visible until the next start, and the next entry tries again.
        }
    }
}
