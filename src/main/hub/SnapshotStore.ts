import type { Snapshot } from '../../shared/types.ts';

/** Holds the state and only reports the parts that have changed. */
export class SnapshotStore {
    current: Snapshot;
    private readonly sent = new Map<keyof Snapshot, string>();
    private readonly onChange: (part: Partial<Snapshot>) => void;

    constructor(start: Snapshot, onChange: (part: Partial<Snapshot>) => void) {
        this.current = start;
        this.onChange = onChange;
    }

    publish(part: Partial<Snapshot>): void {
        const changed: Partial<Snapshot> = {};
        for (const key of Object.keys(part) as (keyof Snapshot)[]) {
            const text = JSON.stringify(part[key]);
            if (this.sent.get(key) === text) continue;
            this.sent.set(key, text);
            Object.assign(changed, { [key]: part[key] });
        }
        if (Object.keys(changed).length === 0) return;
        this.current = { ...this.current, ...changed };
        this.onChange(changed);
    }
}
