import { join } from 'node:path';
import type { SessionSummary } from '../../shared/types.ts';
import { CLAUDE } from '../app/store.ts';
import { liveSessions, type LiveSession } from '../claude/live-sessions.ts';
import { isStoppedBy, sessionState, workerState } from '../claude/session-state.ts';
import type { Terminals } from '../claude/terminals.ts';
import { currentPath } from '../app/moves.ts';
import { repoOf } from '../projects/git.ts';
import type { RawSummary } from '../transcripts/transcript-parser.ts';
import { NO_WAITS } from '../transcripts/wait-reader.ts';
import type { Transcripts } from '../transcripts/transcripts.ts';
import type { SnapshotStore } from './SnapshotStore.ts';
import { t } from '../../texts/index.ts';

const MAX_REPOS = 6;
/** How long a finished worker stays around so that its report can be found. */
const KEEP_FINISHED = 3600_000;

interface SessionBoardDeps {
    transcripts: () => Transcripts;
    terminals: () => Terminals;
    isFocused: () => boolean;
    prunePreviews: (terminalIds: string[]) => void;
    /** A session has finished or is asking something while nobody is looking at it. */
    onAttention: (session: SessionSummary) => void;
}

function emptySession(id: string, cwd: string): RawSummary {
    return { id, title: t.sessions.newSession, cwd, dirs: [cwd], startedAt: Date.now(), updatedAt: Date.now(), toolCount: 0, messageCount: 0, mix: [0, 0, 0, 0, 0], topTools: [], usage: {}, lastText: '', lastStep: '', asking: false, isAnswered: false, waits: NO_WAITS, foreground: [] };
}

/** Combines transcripts, running processes and terminals into the sessions the interface shows. */
export class SessionBoard {
    live: LiveSession[] = [];
    /** The sessions currently shown large. */
    private viewed = new Set<string>();
    private readonly unseen = new Set<string>();
    private readonly lastStatus = new Map<string, string>();
    private readonly busySince = new Map<string, number>();
    private readonly finishedAt = new Map<string, number>();
    private readonly alerted = new Set<string>();
    private readonly store: SnapshotStore;
    private readonly deps: SessionBoardDeps;

    constructor(store: SnapshotStore, deps: SessionBoardDeps) {
        this.store = store;
        this.deps = deps;
    }

    view(sessionIds: string[]): void {
        this.viewed = new Set(sessionIds);
        this.seeViewed();
    }

    isElsewhere(terminalId: string): boolean {
        const { terminals } = this.store.current;
        const sessionId = terminals.find((entry) => entry.id === terminalId)?.sessionId;
        // The master stands beside the others and hides none of them.
        const master = terminals.find((entry) => entry.role === 'master')?.sessionId;
        return [...this.viewed].some((id) => id !== master) && !(sessionId && this.viewed.has(sessionId));
    }

    seeViewed(): void {
        for (const sessionId of this.viewed) this.markSeen(sessionId);
    }

    markSeen(sessionId: string): void {
        if (this.unseen.delete(sessionId)) this.refresh();
    }

    busyCount(): number {
        return this.store.current.sessions.filter((session) => session.terminalId && (session.state === 'busy' || session.state === 'asks')).length;
    }

    readLive(): void {
        this.follow(liveSessions(join(CLAUDE, 'sessions')));
    }

    follow(live: LiveSession[]): void {
        this.live = live;
        this.deps.terminals().followSessions(this.live);
        for (const { sessionId, status } of this.live) {
            const finished = this.lastStatus.get(sessionId) === 'busy' && status !== 'busy';
            if (finished && !(this.viewed.has(sessionId) && this.deps.isFocused())) this.unseen.add(sessionId);
            if (status === 'busy') this.unseen.delete(sessionId);
            this.keepTimes(sessionId, this.lastStatus.get(sessionId), status);
            this.lastStatus.set(sessionId, status);
        }
        this.refresh();
    }

    /** A question does not interrupt the work, it is only finished afterwards. */
    private keepTimes(sessionId: string, before: string | undefined, status: string): void {
        const isWorking = status === 'busy' || status === 'waiting';
        const hasWorked = before === 'busy' || before === 'waiting';
        // At first sight it may have been working for a long time, its beginning is unknown then.
        if (isWorking && before !== undefined && !hasWorked) this.busySince.set(sessionId, Date.now());
        if (isWorking || !hasWorked) return;
        this.busySince.delete(sessionId);
        this.finishedAt.set(sessionId, Date.now());
    }

    refresh(): void {
        const known = new Map(this.deps.transcripts().sessions.map((entry) => [entry.id, entry]));
        // A freshly started window has no transcript yet and should still be there right away.
        for (const info of this.deps.terminals().list()) {
            if (info.kind === 'claude' && info.sessionId && !known.has(info.sessionId)) known.set(info.sessionId, emptySession(info.sessionId, info.cwd));
        }
        for (const entry of this.live) if (!known.has(entry.sessionId)) known.set(entry.sessionId, { ...emptySession(entry.sessionId, entry.cwd), title: entry.name || t.sessions.newSession });
        const sessions = [...known.values()]
            .map((raw) => this.describe(raw, raw.lead ? known.get(raw.lead)?.stopped : undefined))
            .filter((session) => !session.lead || session.state !== 'ended' || this.viewed.has(session.id) || this.isJustFinished(session))
            .sort((a, b) => b.updatedAt - a.updatedAt);
        const terminals = this.deps.terminals().list();
        const pages = this.store.current.pages.filter((page) => terminals.some((terminal) => terminal.id === page.terminalId));
        this.deps.prunePreviews(terminals.map((terminal) => terminal.id));
        this.store.publish({ sessions, terminals, pages, ready: this.deps.transcripts().complete });
        this.alert(sessions);
    }

    private isJustFinished({ lead, updatedAt }: SessionSummary): boolean {
        return Date.now() - updatedAt < KEEP_FINISHED && this.live.some((entry) => entry.sessionId === lead);
    }

    private describe(raw: RawSummary, stoppedByLead?: Record<string, number>): SessionSummary {
        const live = this.live.find((entry) => entry.sessionId === raw.id);
        const terminal = this.deps.terminals().ofSession(raw.id);
        const { asking, dirs, isAnswered, finished: isSignedOff, stopped: _stopped, waits: _waits, foreground: _foreground, ...rest } = raw;
        const finished = isSignedOff || isStoppedBy(stoppedByLead, raw);
        const isHeld = !live && terminal !== undefined && this.deps.terminals().isHeldAtStart(terminal.id);
        const repos = [...new Set(dirs.flatMap((dir) => repoOf(currentPath(dir)) ?? []))].slice(0, MAX_REPOS);
        return {
            ...rest,
            title: raw.title || (raw.lead ? t.sessions.helper : t.sessions.untitled),
            repos,
            state: raw.lead ? workerState({ isAnswered, ...(finished ? { finished } : {}) }, this.live.some((entry) => entry.sessionId === raw.lead)) : isHeld ? 'asks' : sessionState({ live: live?.status, asking, unseen: this.unseen.has(raw.id), hasTerminal: !!terminal }),
            ...(isHeld ? { lastStep: t.sessions.claudeCodeIsAskingSomething } : {}),
            ...(this.busySince.has(raw.id) ? { busySince: this.busySince.get(raw.id) } : {}),
            ...(this.finishedAt.has(raw.id) ? { finishedAt: this.finishedAt.get(raw.id) } : {}),
            external: !!live && !terminal,
            ...((asking || isHeld) && !live && !raw.lead ? { hasOpenQuestion: true } : {}),
            ...(terminal ? { terminalId: terminal.id } : {}),
        };
    }

    private alert(sessions: SessionSummary[]): void {
        for (const session of sessions) {
            const needsYou = session.state === 'asks' || session.state === 'done';
            const inView = this.viewed.has(session.id) && this.deps.isFocused();
            if (!needsYou) this.alerted.delete(session.id);
            else if (!this.alerted.has(session.id)) {
                this.alerted.add(session.id);
                if (!inView) this.deps.onAttention(session);
            }
        }
    }
}
