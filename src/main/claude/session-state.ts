import type { SessionState } from '../../shared/types.ts';

/** How long a worker can still write its last line after being stopped. */
const STOP_TAKES = 2000;

interface Situation {
    /** Status from Claude Code, missing if the session is not running. */
    live?: string;
    asking: boolean;
    unseen: boolean;
    hasTerminal: boolean;
}

/** Only the lead shows that a worker was stopped. If it writes again afterwards, it is working again. */
export function isStoppedBy(stopped: Record<string, number> | undefined, { id, title, updatedAt }: { id: string; title: string; updatedAt: number }): boolean {
    const at = stopped?.[id.replace(/^agent-/, '')] ?? stopped?.[title];
    return at !== undefined && at + STOP_TAKES >= updatedAt;
}

/** A worker does not report its status itself, its last line shows it. */
export function workerState(raw: { finished?: boolean; isAnswered: boolean }, isLeadLive: boolean): SessionState {
    if (raw.finished || !isLeadLive) return 'ended';
    return raw.isAnswered ? 'ready' : 'busy';
}

export function sessionState({ live, asking, unseen, hasTerminal }: Situation): SessionState {
    if (live === undefined) return hasTerminal ? 'paused' : 'ended';
    if (live === 'waiting' || (asking && live !== '')) return 'asks';
    if (live === 'busy') return 'busy';
    return unseen ? 'done' : 'ready';
}
