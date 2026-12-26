import type { OpenTerminal, Snapshot } from '../../shared/types.ts';
import type { Watch } from '../../shared/watches.ts';
import { watchResult, watchTitle } from '../../shared/watch-words.ts';
import { readOutput } from '../claude/background.ts';
import { t } from '../../texts/index.ts';
import { ClaudeWatches, type ClaudeState } from './claude-watches.ts';
import { look, readTarget, WatchList, type OwnWatch } from './WatchList.ts';

/** Whoever is typing should not find a foreign text in their input. */
const QUIET_FOR = 20_000;

interface WatchesDeps {
    state: () => Pick<Snapshot, 'sessions' | 'terminals' | 'shells' | 'github' | 'builds' | 'buildsAt'>;
    claude: () => Pick<ClaudeState, 'sessions' | 'live'>;
    publish: (watches: Watch[]) => void;
    onEnd: (watch: Watch) => void;
    stopShell: (pid: number) => Promise<void>;
    /** Presses Esc in the window; whether Claude Code has confirmed that nothing is scheduled any more. */
    cancelWakeup: (terminalId: string) => Promise<boolean>;
    touchedAt: (terminalId: string) => number;
    /** Sends the text; if the session is paused, it carries on with it. */
    carryOn: (terminal: OpenTerminal, text: string) => void;
}

/** Everything that is being waited for: what Claude has started and what the person watches on GitHub. */
export class Watches {
    private readonly list: WatchList;
    private readonly claude: ClaudeWatches;
    private readonly deps: WatchesDeps;
    private fromClaude: Watch[] = [];

    constructor(list: WatchList, deps: WatchesDeps) {
        this.list = list;
        this.claude = new ClaudeWatches(list.stopped);
        this.deps = deps;
    }

    /** Deploys and PRs are otherwise only queried every two minutes. */
    get isWaitingForGitHub(): boolean {
        return this.list.entries.some((entry) => entry.state === 'running' && entry.kind !== 'build');
    }

    /** Only after the processes have been read, otherwise everything would look cancelled. */
    readClaude(): void {
        this.fromClaude = this.claude.read({ ...this.deps.claude(), shells: this.deps.state().shells });
        this.publish();
    }

    checkGitHub(): void {
        const ended = this.list.check(this.deps.state());
        for (const watch of ended) this.deps.onEnd(watch);
        this.publish();
    }

    /** Tells waiting sessions about the end as soon as nothing gets in the way there. */
    tick(now = Date.now()): void {
        for (const watch of this.list.entries.filter((entry) => entry.isOwed)) this.pay(watch, now);
    }

    add(value: unknown): void {
        const target = readTarget(value);
        const found = target && look(target, this.deps.state());
        if (!target || !found || found === 'gone' || found.state !== 'running') throw new Error(t.sessions.thisCannotBeWatched);
        this.list.add(target, found);
        this.checkGitHub();
    }

    setNext(id: string, terminalId: string): void {
        if (terminalId && !this.deps.state().terminals.some((entry) => entry.id === terminalId && entry.kind === 'claude')) throw new Error(t.sessions.thisSessionNoLongerExists);
        this.list.setNext(id, terminalId);
        this.publish();
    }

    async end(id: string): Promise<void> {
        if (this.list.remove(id)) return this.publish();
        const watch = this.fromClaude.find((entry) => entry.id === id && entry.state === 'running');
        if (!watch) throw new Error(t.sessions.thisIsNoLongerRunning);
        if (watch.kind === 'wakeup') await this.cancelWakeup(watch);
        else {
            const pid = this.deps.state().shells.find((shell) => shell.taskId === id)?.pid;
            if (pid === undefined) throw new Error(t.sessions.thisIsNoLongerRunning);
            await this.deps.stopShell(pid);
        }
        this.claude.stop(id);
        this.readClaude();
    }

    output(id: string): string {
        const start = this.deps.claude().sessions.flatMap(({ waits }) => waits.shells).find((entry) => entry.id === id);
        return start?.output ? readOutput(start.output) : '';
    }

    private async cancelWakeup({ id, sessionId }: Watch): Promise<void> {
        const session = this.deps.state().sessions.find((entry) => entry.id === sessionId);
        if (!session?.terminalId) throw new Error(t.sessions.thisSessionRunsElsewhere);
        // Esc would interrupt the work or reject the question instead.
        if (session.state === 'busy' || session.state === 'asks') throw new Error(t.sessions.claudeIsStillBusyWait);
        if (!(await this.deps.cancelWakeup(session.terminalId))) throw new Error(t.sessions.theWakeupIsStillScheduled);
        this.list.rememberStopped(id);
    }

    private pay(watch: OwnWatch, now: number): void {
        const { terminals, sessions } = this.deps.state();
        const terminal = terminals.find((entry) => entry.id === watch.nextTerminalId);
        if (!terminal) return this.list.settle(watch.id);
        const isAsking = sessions.some((session) => session.id === terminal.sessionId && session.state === 'asks');
        if (isAsking || now - this.deps.touchedAt(terminal.id) < QUIET_FOR) return;
        try {
            this.deps.carryOn(terminal, t.sessions.whatYouWaitedForIsFinished(watchTitle(watch), watchResult(watch), watch.url ?? ''));
        } catch {
            // Another text is still waiting for this window, the next round tries again.
            return;
        }
        this.list.settle(watch.id);
    }

    private publish(): void {
        this.deps.publish([...this.fromClaude, ...this.list.entries.map(({ isOwed: _isOwed, ...entry }): Watch => entry)].sort((a, b) => a.startedAt - b.startedAt));
    }
}
