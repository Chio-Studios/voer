/** The first three are started by Claude, the others by a click on “Watch”. */
export type WatchKind = 'monitor' | 'command' | 'wakeup' | 'build' | 'deploy' | 'pull';
export type WatchState = 'running' | 'ok' | 'failed' | 'cancelled';

/** Something that is being waited for until it is finished. */
export interface Watch {
    id: string;
    kind: WatchKind;
    title: string;
    state: WatchState;
    startedAt: number;
    endedAt?: number;
    /** The last thing it reported, in its own words. */
    lastWords?: string;
    /** When a scheduled wakeup is due. */
    dueAt?: number;
    /** For Claude's own the session it runs in. */
    sessionId?: string;
    /** File with the output is there. */
    hasOutput?: boolean;
    /** For what the person has created: where it is, and which window carries on afterwards. */
    target?: WatchTarget;
    url?: string;
    nextTerminalId?: string;
}

/** What can be watched on GitHub. `id` is the number of the run or PR, for deploys the environment. */
export interface WatchTarget {
    kind: 'build' | 'deploy' | 'pull';
    repo: string;
    id: string;
}

export const targetKey = ({ kind, repo, id }: WatchTarget) => `${kind} ${repo} ${id}`;

/** How long the result stays in the list. */
export const KEEP_RESULT = 10 * 60_000;
