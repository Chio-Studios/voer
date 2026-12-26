import { fencedBlocks } from '../../shared/fences.ts';
import { builtInRelay, stillRunning, type Relay } from '../../shared/relay.ts';
import type { BackgroundShell, ChatMessage, OpenTerminal, SessionSummary } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';

const MARK = 'follow-up-prompt';
const MAX_PROMPT = 50_000;
/** The longest it takes until a finished answer is in the transcript. */
const WRITTEN_AFTER = 6000;
/** How long Claude may take to start on the task. */
const STARTS_WITHIN = 30_000;
const CLEARS_WITHIN = 25_000;
/** Right after `/clear` Claude Code does not accept input yet. */
const SETTLES_AFTER = 1200;

/** Always added at the end, even to the person's own text: this is how the app recognizes the follow-up prompt. */
const closing = () => t.sessions.endYourLastAnswer(MARK);

export const relayRequest = (text: string) => `${text.trim() || builtInRelay()}\n\n${closing()}`;

/** The follow-up prompt from an answer after `since`; with several, the last one counts. */
export function relayPromptIn(messages: ChatMessage[], since: number): string {
    const blocks = messages.filter((message) => message.from === 'claude' && message.at >= since).flatMap((message) => fencedBlocks(message.text));
    return blocks.findLast(({ language, text }) => language.toLowerCase() === MARK && text !== '')?.text ?? '';
}

export interface RelayAccess {
    sessions: () => SessionSummary[];
    terminals: () => OpenTerminal[];
    shells: () => BackgroundShell[];
    messages: (sessionId: string) => Promise<ChatMessage[]>;
    isReady: (terminalId: string) => boolean;
    /** When someone last typed in this window or put something into the input. */
    touchedAt: (terminalId: string) => number;
    send: (terminalId: string, text: string) => boolean;
    settings: () => { relayText: string; relayAuto: boolean };
    publish: (relays: Relay[]) => void;
}

interface Entry extends Relay {
    sessionId: string;
    startedAt: number;
    hasBegun: boolean;
    quietSince?: number;
    clearedAt?: number;
    changedAt?: number;
}

/** Leads a full session over into a fresh one: save progress, `/clear`, send the follow-up prompt. */
export class Relays {
    private readonly entries = new Map<string, Entry>();
    private readonly access: RelayAccess;
    private isReading = false;

    constructor(access: RelayAccess) {
        this.access = access;
    }

    start(terminalId: string, now = Date.now()): void {
        const { sessionId } = this.openTerminal(terminalId);
        const stage = this.entries.get(terminalId)?.stage;
        if (stage && stage !== 'failed') throw new Error(t.sessions.aHandoffIsAlreadyRunning);
        const session = this.session(sessionId);
        if (session?.state === 'asks') throw new Error(t.sessions.claudeIsWaiting);
        if (!session || session.messageCount === 0) throw new Error(t.sessions.thereIsNothingToHand);
        this.entries.set(terminalId, { terminalId, sessionId, stage: 'writing', prompt: '', note: '', startedAt: now, hasBegun: false });
        this.access.send(terminalId, relayRequest(this.access.settings().relayText));
        this.publish();
    }

    /** `isForced`: even if workers or background commands are still running. */
    go(terminalId: string, prompt: string, isForced: boolean, now = Date.now()): void {
        const entry = this.entries.get(terminalId);
        const text = prompt.trim().slice(0, MAX_PROMPT);
        if (entry?.stage !== 'review') throw new Error(t.sessions.thisHandoffNoLongerExists);
        if (!text) throw new Error(t.sessions.theFollowUpPrompt);
        const { sessionId } = this.openTerminal(terminalId);
        if (sessionId !== entry.sessionId) throw new Error(t.sessions.aDifferentSessionIsRunning);
        const state = this.session(sessionId)?.state;
        if (state === 'busy' || state === 'asks') throw new Error(t.sessions.claudeIsStillBusyWait);
        const running = this.running(sessionId);
        if (running && !isForced) throw new Error(t.sessions.somethingIsStillRunning(running));
        this.change(entry, { stage: 'clearing', prompt: text, note: '' });
        entry.clearedAt = now;
        this.access.send(terminalId, '/clear');
    }

    cancel(terminalId: string): void {
        if (this.entries.get(terminalId)?.stage === 'clearing') throw new Error(t.sessions.theContextIsBeingCleared);
        if (this.entries.delete(terminalId)) this.publish();
    }

    async tick(now = Date.now()): Promise<void> {
        if (this.isReading) return;
        this.isReading = true;
        try {
            for (const entry of [...this.entries.values()]) await this.step(entry, now);
        } finally {
            this.isReading = false;
        }
    }

    private async step(entry: Entry, now: number): Promise<void> {
        const terminal = this.access.terminals().find((info) => info.id === entry.terminalId);
        if (!terminal) return this.drop(entry);
        if (entry.stage === 'failed') return;
        if (!terminal.running) return this.fail(entry, t.sessions.claudeCodeWasEnded);
        if (entry.stage === 'clearing') return this.finish(entry, terminal, now);
        // Whoever types `/clear` themselves already has the handoff behind them.
        if (terminal.sessionId !== entry.sessionId) return this.drop(entry);
        if (entry.stage === 'writing') await this.read(entry, now);
    }

    private async read(entry: Entry, now: number): Promise<void> {
        const state = this.session(entry.sessionId)?.state;
        if (state === 'busy' || state === 'asks') {
            entry.hasBegun = true;
            entry.quietSince = undefined;
            return this.change(entry, { note: state === 'asks' ? t.sessions.claudeIsAskingYouSomething : '' });
        }
        const prompt = relayPromptIn(await this.access.messages(entry.sessionId), entry.startedAt);
        // Someone may have cancelled while it was reading.
        if (this.entries.get(entry.terminalId) !== entry) return;
        if (prompt) return this.offer(entry, prompt, now);
        entry.quietSince ??= now;
        // Claude is then waiting for its workers and writes the prompt afterwards.
        if (this.access.sessions().some((session) => session.lead === entry.sessionId && session.state === 'busy')) return this.change(entry, { note: t.sessions.claudeIsStillWaiting });
        if (entry.hasBegun && now - entry.quietSince > WRITTEN_AFTER) this.fail(entry, t.sessions.claudeDidNotWrite);
        else if (!entry.hasBegun && now - entry.startedAt > STARTS_WITHIN) this.fail(entry, t.sessions.claudeDidNotStart);
    }

    private offer(entry: Entry, prompt: string, now: number): void {
        this.change(entry, { stage: 'review', prompt, note: '' });
        if (!this.access.settings().relayAuto) return;
        if (this.access.touchedAt(entry.terminalId) > entry.startedAt) return this.change(entry, { note: t.sessions.youHaveTyped });
        if (this.running(entry.sessionId)) return;
        this.go(entry.terminalId, prompt, false, now);
    }

    private finish(entry: Entry, terminal: OpenTerminal, now: number): void {
        const isFresh = terminal.sessionId !== entry.sessionId && this.access.isReady(entry.terminalId);
        if (isFresh) entry.changedAt ??= now;
        if (entry.changedAt !== undefined && now - entry.changedAt >= SETTLES_AFTER) {
            this.access.send(entry.terminalId, entry.prompt);
            return this.drop(entry);
        }
        if (!isFresh && now - (entry.clearedAt ?? now) > CLEARS_WITHIN) this.fail(entry, t.sessions.claudeCodeDidNotClear);
    }

    private openTerminal(terminalId: string): OpenTerminal & { sessionId: string } {
        const terminal = this.access.terminals().find((entry) => entry.id === terminalId);
        if (terminal?.kind !== 'claude' || !terminal.sessionId) throw new Error(t.sessions.thisClaudeWindowIsNo);
        if (!terminal.running || !this.access.isReady(terminalId)) throw new Error(t.sessions.claudeCodeIsNotAccepting);
        return { ...terminal, sessionId: terminal.sessionId };
    }

    private session(sessionId: string): SessionSummary | undefined {
        return this.access.sessions().find((session) => session.id === sessionId);
    }

    private running(sessionId: string): string {
        return stillRunning(sessionId, this.access.sessions(), this.access.shells());
    }

    private change(entry: Entry, patch: Partial<Relay>): void {
        const before = `${entry.stage} ${entry.note} ${entry.prompt}`;
        Object.assign(entry, patch);
        if (before !== `${entry.stage} ${entry.note} ${entry.prompt}`) this.publish();
    }

    private fail(entry: Entry, note: string): void {
        this.change(entry, { stage: 'failed', note });
    }

    private drop(entry: Entry): void {
        this.entries.delete(entry.terminalId);
        this.publish();
    }

    private publish(): void {
        this.access.publish([...this.entries.values()].map(({ terminalId, stage, prompt, note }) => ({ terminalId, stage, prompt, note })));
    }
}
