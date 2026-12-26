import type { AwaySpan } from '../../shared/away.ts';

const MINUTE = 60_000;

interface AwayWatchDeps {
    /** Counts from this many minutes on, 0 means never. */
    minutes: () => number;
    /** A window of the app is in front. */
    isFocused: () => boolean;
    /** Seconds since someone last did something on this Mac. */
    idleSeconds: () => number;
    onReturn: (span: AwaySpan) => void;
}

/**
 * Notices when someone comes back after a break. It asks macOS and not the interface: the interface does not see input
 * in the preview, and sometimes it is Claude clicking there.
 */
export class AwayWatch {
    private activeAt: number;
    private readonly deps: AwayWatchDeps;

    constructor(deps: AwayWatchDeps, now = Date.now()) {
        this.deps = deps;
        this.activeAt = now;
    }

    look(now = Date.now()): void {
        if (!this.deps.isFocused()) return;
        const touchedAt = now - this.deps.idleSeconds() * 1000;
        if (touchedAt <= this.activeAt) return;
        const from = this.activeAt;
        this.activeAt = touchedAt;
        const minutes = this.deps.minutes();
        if (minutes > 0 && touchedAt - from >= minutes * MINUTE) this.deps.onReturn({ from, to: touchedAt });
    }
}
