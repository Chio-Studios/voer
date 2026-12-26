import type { OpenTerminal, SessionState, SessionSummary, Snapshot } from '../../shared/types.ts';
import type { View } from './store.ts';
import { t } from '../../texts/index.ts';

export interface Tab {
    key: string;
    view: View;
    title: string;
    line: string;
    state: SessionState;
    terminal?: OpenTerminal;
}

export const STATE_TEXT: Record<SessionState, string> = { get asks() { return t.lib.isAskingYou; }, get done() { return t.lib.finished; }, get busy() { return t.lib.working2; }, get ready() { return t.lib.ready2; }, get paused() { return t.lib.paused; }, get ended() { return t.lib.ended; } };

const RANK: Record<SessionState, number> = { asks: 0, done: 1, busy: 2, ready: 2, paused: 2, ended: 3 };

export const needsYou = (state: SessionState) => state === 'asks' || state === 'done';

function lineOf(session: SessionSummary): string {
    if (session.state === 'asks') return session.lastStep || t.lib.isAskingYouSomething;
    if (session.state === 'done') return t.lib.finishedNotLookedAtYet;
    if (session.state === 'busy') return session.lastStep || t.lib.working;
    if (session.external) return t.lib.readyRunningInAnotherTerminal;
    return session.state === 'paused' ? t.lib.pausedOpeningResumesIt : t.lib.ready;
}

/** Everything that is open. Whoever needs something from you is in front, the rest keeps its order. */
export function openTabs({ sessions, terminals }: Pick<Snapshot, 'sessions' | 'terminals'>): Tab[] {
    const own = terminals.filter((terminal) => terminal.role !== 'master' && !terminal.belongsTo).map((terminal): Tab => {
        const session = sessions.find((entry) => entry.id === terminal.sessionId);
        const view: View = { kind: 'terminal', id: terminal.id };
        if (session) return { key: terminal.id, view, title: session.title, line: lineOf(session), state: session.state, terminal };
        return { key: terminal.id, view, title: terminal.title, line: terminal.running ? t.lib.terminal : t.lib.terminalPaused, state: terminal.running ? 'ready' : 'paused', terminal };
    });
    const elsewhere = sessions.filter((session) => session.external).map((session): Tab => ({ key: session.id, view: { kind: 'session', id: session.id }, title: session.title, line: lineOf(session), state: session.state }));
    return [...own, ...elsewhere].sort((a, b) => RANK[a.state] - RANK[b.state]);
}

/** The master as an entry for “waiting for you”; it has no tab. */
export function masterTab({ sessions, terminals }: Pick<Snapshot, 'sessions' | 'terminals'>): Tab | undefined {
    const terminal = terminals.find((entry) => entry.role === 'master');
    const session = sessions.find((entry) => entry.id === terminal?.sessionId);
    return terminal && session ? { key: terminal.id, view: { kind: 'terminal', id: terminal.id }, title: t.lib.master, line: lineOf(session), state: session.state, terminal } : undefined;
}
