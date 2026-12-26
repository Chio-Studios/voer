import { KEEP_RESULT, type Watch } from '../../shared/watches.ts';
import type { BackgroundShell } from '../../shared/types.ts';
import type { LiveSession } from '../claude/live-sessions.ts';
import type { RawSummary } from '../transcripts/transcript-parser.ts';
import type { StartedShell, WaitEnd } from '../transcripts/wait-reader.ts';

/** Anything shorter is over before someone could look at it. */
const LEAST = 10_000;
/** The process is gone a little earlier than its end is in the transcript. */
const END_TAKES = 8000;
/** Older starts without an end are left over from sessions long gone. */
const FORGET_AFTER = 12 * 3600_000;
/** How much later than planned a wakeup still comes. */
const DUE_TOLERANCE = 2 * 60_000;

type Raw = Pick<RawSummary, 'id' | 'previous' | 'waits'>;

export interface ClaudeState {
    sessions: Raw[];
    live: Pick<LiveSession, 'sessionId' | 'status'>[];
    shells: BackgroundShell[];
}

/**
 * What Claude is waiting for, across all sessions. Whether something is running is decided by the real processes,
 * how it ended by the transcripts. After `/clear` the end is in a different transcript than the start.
 */
export class ClaudeWatches {
    /** Ended from here, nobody needs a result for that. */
    private readonly stopped: Set<string>;
    /** Whatever has opened a port is a server and never gets finished. */
    private readonly servers = new Set<string>();
    private readonly missingSince = new Map<string, number>();

    constructor(stopped: string[] = []) {
        this.stopped = new Set(stopped);
    }

    stop(id: string): void {
        this.stopped.add(id);
    }

    read({ sessions, live, shells }: ClaudeState, now = Date.now()): Watch[] {
        for (const shell of shells) if (shell.taskId && shell.ports.length > 0) this.servers.add(shell.taskId);
        const heirs = new Map(sessions.flatMap((session): [string, Raw][] => (session.previous ? [[session.previous, session]] : [])));
        const lineOf = (session: Raw): Raw[] => {
            const line = [session];
            for (let next = heirs.get(session.id); next && !line.includes(next); next = heirs.get(next.id)) line.push(next);
            return line;
        };
        const ends = new Map<string, WaitEnd>();
        for (const { waits } of sessions) for (const [id, end] of Object.entries(waits.ends)) if (end.at < (ends.get(id)?.at ?? Infinity)) ends.set(id, end);
        const words = new Map(sessions.flatMap(({ waits }) => Object.entries(waits.words)));
        const running = new Map(shells.flatMap((shell): [string, BackgroundShell][] => (shell.taskId ? [[shell.taskId, shell]] : [])));

        const found = sessions.flatMap((session) => {
            const line = lineOf(session);
            const holder = line.at(-1) ?? session;
            const fromShells = session.waits.shells.flatMap((start) => {
                if (this.stopped.has(start.id) || this.servers.has(start.id)) return [];
                const shell = running.get(start.id);
                const base: Watch = { id: start.id, kind: start.kind, title: start.label || start.command, state: 'running', startedAt: start.at, sessionId: shell?.sessionId ?? holder.id, ...(words.has(start.id) ? { lastWords: words.get(start.id) } : {}), ...(start.output ? { hasOutput: true } : {}) };
                const isLive = live.some((entry) => entry.sessionId === holder.id);
                return this.shell(base, { start, end: ends.get(start.id), isRunning: shell !== undefined || (start.command === '' && isLive && now < (start.endsBy ?? 0)) }, now);
            });
            return [...fromShells, ...this.wakeup(line, live, now)];
        });
        return found.sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0) || a.startedAt - b.startedAt);
    }

    private shell(base: Watch, { start, end, isRunning }: { start: StartedShell; end: WaitEnd | undefined; isRunning: boolean }, now: number): Watch[] {
        if (end) {
            const isFresh = now - end.at < KEEP_RESULT && end.at - start.at >= LEAST;
            // Someone has ended it on purpose, there is no result.
            return isFresh && end.state !== 'cancelled' ? [{ ...base, state: end.state, endedAt: end.at }] : [];
        }
        if (isRunning) {
            this.missingSince.delete(start.id);
            return now - start.at < LEAST ? [] : [base];
        }
        if (now - start.at > FORGET_AFTER) return [];
        const since = this.missingSince.get(start.id) ?? now;
        this.missingSince.set(start.id, since);
        if (now - since < END_TAKES) return [];
        return now - since < KEEP_RESULT ? [{ ...base, state: 'cancelled', endedAt: since }] : [];
    }

    private wakeup(line: Raw[], live: ClaudeState['live'], now: number): Watch[] {
        const wakeup = line[0]?.waits.wakeup;
        if (!wakeup || this.stopped.has(wakeup.id)) return [];
        const holder = line.at(-1)?.id ?? '';
        const base: Watch = { id: wakeup.id, kind: 'wakeup', title: wakeup.label, state: 'running', startedAt: wakeup.at, sessionId: holder, dueAt: wakeup.dueAt };
        const firedAt = line.map(({ waits }) => waits.wokenAt ?? 0).find((at) => at >= wakeup.at);
        if (line.some(({ waits }) => (waits.wakeup?.at ?? 0) > wakeup.at)) return [];
        if (firedAt) return now - firedAt < KEEP_RESULT ? [{ ...base, state: 'ok', endedAt: firedAt }] : [];
        if (line.some(({ waits }) => (waits.unplannedAt ?? 0) > wakeup.at)) return [];
        const status = live.find((entry) => entry.sessionId === holder)?.status;
        // Esc in the window cancels it too and leaves no trace in the transcript.
        const isOverdue = now > wakeup.dueAt + DUE_TOLERANCE && status !== 'busy';
        return status === undefined || isOverdue ? [] : [base];
    }
}
