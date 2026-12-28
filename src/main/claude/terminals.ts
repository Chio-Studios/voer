import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { spawn, type IPty } from 'node-pty';
import type { OpenTerminal } from '../../shared/types.ts';
import { APP_NAME } from '../../shared/product.ts';
import { projectName } from '../projects/git.ts';
import { platform } from '../platform/index.ts';
import { system } from '../../shared/platform.ts';
import { plainOutput } from './background.ts';
import type { LiveSession } from './live-sessions.ts';
import { isTyping, withoutAnswers, type TerminalSize } from '../../shared/terminal.ts';
import { OutputLog } from './OutputLog.ts';
import { HERE, SizeKeeper } from './SizeKeeper.ts';
import { locale, SpokenError, t } from '../../texts/index.ts';

/** How a window is stored on disk: including text still waiting for its input. */
export type SavedTerminal = OpenTerminal & { draft?: string };

interface Entry {
    info: OpenTerminal;
    pty?: IPty;
    /** The latest output, so that a reloaded window is not empty. */
    output: OutputLog;
    sizes: SizeKeeper;
    /** What the running program was told last. */
    size?: TerminalSize;
    /** Whose size it was when everyone was told last. */
    toldOwner?: string | undefined;
    /** Text that goes into the input as soon as Claude Code is ready. */
    draft?: string;
    /** Send the text right afterwards. */
    isDraftSent?: boolean;
    /** Claude Code has reported and accepts input. */
    isReady?: boolean;
    startedAt?: number;
    /** When someone last typed or text went into the input without being sent. */
    touchedAt?: number;
    /** There may be something in the input that was never sent. Rather too often than too rarely. */
    hasInput?: boolean;
    /** When Enter was pressed, 0 if something went into the input after it. */
    enteredAt?: number;
    /** Enter on a question of Claude Code. */
    answeredAt?: number;
    /** From the last report of Claude Code. */
    status?: string;
    /** Claude Code has reported at least once since the start. */
    hasReported?: boolean;
    /** Command that runs once at the first start. */
    command?: string;
}

export type SizeListener = (id: string, size: TerminalSize, owns: (viewer: string) => boolean) => void;

interface Listeners {
    onData: (id: string, data: string) => void;
    onExit: (id: string) => void;
    onChange: () => void;
    /** `owner` is whose size it is, see `SizeKeeper`. */
    onSize?: SizeListener;
    /** A program begins on an empty screen. Without a viewer nobody has asked for it to be shown. */
    onStart?: (id: string, viewer: string | undefined) => void;
}

const DRAFT_DELAY = 900;
/** How long Claude Code gets to answer an Esc. */
const ESCAPE_TAKES = 1200;
/** Until Claude Code surely says that its question is answered. Whatever is typed by then may already be in the input. */
const ANSWER_SETTLES = 1000;
/** How long Claude Code may take to start, three to five seconds were measured. */
const START_TAKES = 12_000;
const PASTE_START = '\x1b[200~';
const PASTE_END = '\x1b[201~';

/**
 * Without this, node-pty starts a helper with our own program as Node when a terminal closes. The finished app does not allow that
 * and would open a second time instead.
 */
const CONSOLE = () => (system() === 'windows' ? { useConptyDll: true } : {});

/**
 * What a running session leaves to its children would confuse a new one. On the Mac the profile of the shell sets the person's own
 * values again. On Windows there is no shell in between, so those have to stay.
 */
export const isFromSession = (name: string) => (system() === 'windows' ? /^(?:CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_CODE_(?:ENTRYPOINT|EXECPATH|SSE_PORT|(?:MESSAGING|SESSION|CHILD|STARTER)_\w+))$/i.test(name) : name.startsWith('CLAUDE'));

function environment(): Record<string, string> {
    const own = Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !isFromSession(entry[0]) && !/^(ELECTRON|npm_|PNPM_|VITE_|NODE_ENV|NODE_OPTIONS|INIT_CWD)/.test(entry[0]));
    return { ...Object.fromEntries(own), TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: APP_NAME, LANG: process.env.LANG ?? `${locale().replace('-', '_')}.UTF-8` };
}

/** Text as a paste: control characters would otherwise count as keys. */
export function asPaste(text: string): string {
    return PASTE_START + text.replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '') + PASTE_END;
}

/** The words are drawn individually, with jumps in between. */
export const saysCancelled = (output: string) => plainOutput(output).replace(/[^a-z]/gi, '').toLowerCase().includes('wakeupcancelled');

/** The letter for “yes”, in the language of Windows: `Terminate batch job (Y/N)?`, `Batchvorgang abbrechen (J/N)?`. */
export const stopAnswer = (output: string): string | undefined => /\(([a-z])\/[a-z]\)\?\s*$/i.exec(plainOutput(output))?.[1];

export class Terminals {
    private readonly entries = new Map<string, Entry>();
    private readonly listeners: Listeners;
    private readonly hasTranscript: (sessionId: string) => boolean;
    private readonly claudeArgs: (terminalId: string) => string[];
    private readonly statusNow: (pid: number) => string | undefined;

    constructor(saved: SavedTerminal[], listeners: Listeners, hasTranscript: (sessionId: string) => boolean, claudeArgs: (terminalId: string) => string[], statusNow: (pid: number) => string | undefined = () => undefined) {
        this.listeners = listeners;
        this.hasTranscript = hasTranscript;
        this.claudeArgs = claudeArgs;
        this.statusNow = statusNow;
        for (const { draft, ...info } of saved) this.entries.set(info.id, { info: { ...info, running: false }, output: new OutputLog(), sizes: new SizeKeeper(), ...(draft ? { draft } : {}) });
    }

    list(): OpenTerminal[] {
        return [...this.entries.values()].map((entry) => entry.info);
    }

    /** What was about to be sent is missing here: nothing should start by itself after a restart. */
    saved(): SavedTerminal[] {
        return [...this.entries.values()].map(({ info, draft, isDraftSent }) => ({ ...info, ...(draft && !isDraftSent ? { draft } : {}) }));
    }

    isReady(id: string): boolean {
        return this.entries.get(id)?.isReady === true;
    }

    /** Before its first report Claude Code only asks whether it may trust the folder or an MCP server. */
    isHeldAtStart(id: string, now = Date.now()): boolean {
        const { info, pty, hasReported, startedAt } = this.entries.get(id) ?? {};
        return info?.kind === 'claude' && pty !== undefined && !hasReported && now - (startedAt ?? now) > START_TAKES;
    }

    create(kind: OpenTerminal['kind'], cwd: string, { sessionId, title, project, draft: wanted, isDraftSent, role, command, belongsTo }: { isDraftSent?: boolean; belongsTo?: string; role?: 'master'; sessionId?: string; title?: string; project?: string; draft?: string; command?: string } = {}): OpenTerminal {
        const info: OpenTerminal = { id: randomUUID(), kind, cwd: existsSync(cwd) ? cwd : homedir(), title: title ?? projectName(cwd).name, running: false, ...(project ? { project } : {}), ...(role ? { role } : {}), ...(belongsTo ? { belongsTo } : {}), ...(kind === 'claude' ? { sessionId: sessionId ?? randomUUID() } : {}) };
        // The note is only in the input and does not get sent, the person simply keeps writing behind it.
        const draft = wanted ?? (kind === 'claude' && project && project !== info.cwd && !sessionId ? t.sessions.project(relative(info.cwd, project) || project) : '');
        this.entries.set(info.id, { info, output: new OutputLog(), sizes: new SizeKeeper(), ...(draft ? { draft } : {}), ...(isDraftSent ? { isDraftSent } : {}), ...(command ? { command } : {}) });
        this.listeners.onChange();
        return info;
    }

    /** The terminal inside a Claude window. If one already stands alone for the same project, it moves in, but only for the person here: another device must not get hold of it that way. */
    own(claudeId: string, mayMoveIn = true): OpenTerminal {
        const claude = this.entries.get(claudeId)?.info;
        if (claude?.kind !== 'claude') throw new SpokenError(() => t.sessions.thisClaudeWindowIsNo);
        const known = this.list().find((info) => info.belongsTo === claudeId);
        if (known) return known;
        const place = claude.project ?? claude.cwd;
        const free = mayMoveIn && [...this.entries.values()].find(({ info }) => info.kind === 'shell' && !info.belongsTo && (info.project ?? info.cwd) === place && info.title === projectName(info.cwd).name);
        if (!free) return this.create('shell', place, { belongsTo: claudeId, ...(claude.project ? { project: claude.project } : {}) });
        free.info = { ...free.info, belongsTo: claudeId };
        this.listeners.onChange();
        return free.info;
    }

    /** From now on it stands on its own again. */
    release(id: string): void {
        const entry = this.entries.get(id);
        if (!entry) return;
        const { belongsTo: _claude, ...info } = entry.info;
        entry.info = info;
        this.listeners.onChange();
    }

    /** Where the running ones were started, by process. */
    folders(): [pid: number, folder: string][] {
        return [...this.entries.values()].flatMap(({ info, pty }) => (pty ? [[pty.pid, info.project ?? info.cwd] as [number, string]] : []));
    }

    pidOf(id: string): number | undefined {
        return this.entries.get(id)?.pty?.pid;
    }

    /** Starts the terminal if it is not running yet and returns the output so far. Without a viewer nobody looks at it yet. */
    start(id: string, cols: number, rows: number, viewer?: string): string {
        const entry = this.entries.get(id);
        if (!entry) return '';
        if (viewer !== undefined) this.resize(id, cols, rows, viewer);
        if (entry.pty) return entry.output.whole();
        if (viewer !== undefined) entry.sizes.typed(viewer);
        entry.size = entry.sizes.size ?? { cols, rows };
        const { kind, cwd, sessionId } = entry.info;
        const claude = sessionId && this.hasTranscript(sessionId) ? ['--resume', sessionId] : ['--session-id', sessionId ?? randomUUID()];
        const { file, args } = kind === 'claude' ? platform.shell.claude([...claude, ...this.claudeArgs(id)]) : platform.shell.open();
        const pty = spawn(file, args, { name: 'xterm-256color', cwd: existsSync(cwd) ? cwd : homedir(), ...entry.size, env: environment(), ...CONSOLE() });
        entry.pty = pty;
        entry.output.clear();
        this.listeners.onStart?.(id, viewer);
        entry.isReady = false;
        entry.startedAt = Date.now();
        entry.hasReported = false;
        entry.hasInput = false;
        entry.enteredAt = 0;
        entry.status = '';
        entry.info = { ...entry.info, running: true };
        this.tellSize(id, entry, entry.size);
        pty.onData((data) => {
            entry.output.add(data);
            this.listeners.onData(id, data);
        });
        pty.onExit(() => {
            entry.pty = undefined;
            entry.isReady = false;
            entry.info = { ...entry.info, running: false };
            this.listeners.onExit(id);
            this.listeners.onChange();
        });
        if (entry.command) pty.write(`${entry.command}\r`);
        entry.command = undefined;
        this.listeners.onChange();
        return '';
    }

    /** After Ctrl+C `cmd` asks whether it should really stop, and the terminal would hang there. */
    confirmStop(id: string): void {
        const answer = stopAnswer(this.tail(id, 400));
        if (answer) this.entries.get(id)?.pty?.write(`${answer}\r`);
    }

    tail(id: string, length: number): string {
        return this.entries.get(id)?.output.tail(length) ?? '';
    }

    outputOf(id: string): OutputLog | undefined {
        return this.entries.get(id)?.output;
    }

    write(id: string, data: string, viewer = HERE): void {
        const entry = this.entries.get(id);
        if (!entry) return;
        if (isTyping(data)) {
            entry.touchedAt = Date.now();
            this.noteInput(entry, data);
            entry.sizes.typed(viewer);
            this.applySize(id, entry);
        }
        entry.pty?.write(entry.sizes.owns(viewer) ? data : withoutAnswers(data));
    }

    /** An answer to a question of Claude Code does not land in the input. Asked right now, the last round may be a second old. */
    private noteInput(entry: Entry, data: string): void {
        const status = entry.pty && this.statusNow(entry.pty.pid);
        if ((status ?? entry.status) === 'waiting' && Date.now() - (entry.answeredAt ?? 0) > ANSWER_SETTLES) {
            if (data.endsWith('\r')) entry.answeredAt = Date.now();
            return;
        }
        // Esc and Enter together make a new line, that is what Shift and Enter send.
        entry.enteredAt = data.endsWith('\r') && !data.endsWith('\x1b\r') ? Date.now() : 0;
        if (data !== '\r') entry.hasInput = true;
    }

    /**
     * Enter alone proves nothing: it also makes new lines after a backslash, picks from a menu or answers a question.
     * Claude Code says itself when a prompt went off. Without that, only the step from resting to working counts.
     */
    private noteSent(entry: Entry, { status, promptedAt = 0 }: LiveSession): void {
        const wasResting = entry.status === 'idle' || entry.status === 'shell';
        const isSent = promptedAt > 0 ? promptedAt >= (entry.enteredAt ?? 0) : wasResting && status === 'busy';
        if (entry.enteredAt && isSent) [entry.hasInput, entry.enteredAt] = [false, 0];
    }

    /** Whether anything could already be in the input, also text of the app that is on its way there. */
    hasInput(id: string): boolean {
        const entry = this.entries.get(id);
        return entry === undefined || entry.hasInput === true || entry.draft !== undefined;
    }

    /** Sends what is in the input. Whoever calls this has made sure that no question is open. */
    enter(id: string): void {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.enteredAt = Date.now();
        entry.pty?.write('\r');
    }

    /** Esc takes back a scheduled wakeup, but only with an empty input. Claude Code only says so on the screen. */
    async cancelWakeup(id: string): Promise<boolean> {
        const entry = this.entries.get(id);
        if (!entry?.pty) return false;
        const seen: string[] = [];
        const listener = entry.pty.onData((data) => seen.push(data));
        entry.pty.write('\x1b');
        await new Promise((done) => setTimeout(done, ESCAPE_TAKES));
        listener.dispose();
        return saysCancelled(seen.join(''));
    }

    touchedAt(id: string): number {
        return this.entries.get(id)?.touchedAt ?? 0;
    }

    resize(id: string, cols: number, rows: number, viewer = HERE): void {
        const entry = this.entries.get(id);
        if (cols < 2 || rows < 2 || !entry) return;
        entry.sizes.want(viewer, { cols, rows });
        this.applySize(id, entry);
        // Whoever has just asked for another size has to learn that it stays as it is.
        if (entry.size && !entry.sizes.owns(viewer)) this.tellSize(id, entry, entry.size);
    }

    /** This device no longer looks at it. */
    leave(id: string, viewer: string): void {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.sizes.leave(viewer);
        this.applySize(id, entry);
    }

    private applySize(id: string, entry: Entry): void {
        const { pty, size, sizes } = entry;
        const next = sizes.size;
        if (!pty || !next) return;
        const isSame = size?.cols === next.cols && size.rows === next.rows;
        try {
            if (!isSame) pty.resize(next.cols, next.rows);
        } catch {
            // On Windows a program that has just ended refuses, its end is reported right after.
        }
        entry.size = next;
        if (!isSame || entry.toldOwner !== sizes.owner) this.tellSize(id, entry, next);
    }

    private tellSize(id: string, entry: Entry, size: TerminalSize): void {
        entry.toldOwner = entry.sizes.owner;
        this.listeners.onSize?.(id, size, (viewer) => entry.sizes.owns(viewer));
    }

    sizeOf(id: string): TerminalSize | undefined {
        return this.entries.get(id)?.size;
    }

    owns(id: string, viewer: string): boolean {
        return this.entries.get(id)?.sizes.owns(viewer) !== false;
    }

    insert(id: string, text: string): boolean {
        const entry = this.entries.get(id);
        if (!entry?.pty) return false;
        this.paste(entry, text);
        return true;
    }

    /** If the window is not running, the text waits until Claude Code is ready in it. */
    handOver(id: string, text: string): void {
        const entry = this.entries.get(id);
        if (entry?.info.kind !== 'claude') throw new SpokenError(() => t.sessions.thisSessionIsNoLonger);
        if (entry.pty && entry.isReady) this.paste(entry, text);
        else this.queue(entry, text, false);
    }

    /** A task from the master. If Claude Code is not ready there yet, it goes out afterwards. */
    deliver(id: string, text: string, isSent: boolean): void {
        const entry = this.entries.get(id);
        if (entry?.info.kind !== 'claude') throw new SpokenError(() => t.sessions.thisSessionIsNoLonger);
        if (!entry.pty || !entry.isReady) this.queue(entry, text, isSent);
        else if (isSent) this.send(id, text);
        else this.insert(id, text);
    }

    private paste(entry: Entry, text: string): void {
        entry.touchedAt = Date.now();
        entry.hasInput = true;
        entry.enteredAt = 0;
        entry.pty?.write(asPaste(text));
    }

    private queue(entry: Entry, text: string, isSent: boolean): void {
        // Merged together, the text that should wait for Enter would be sent as well.
        if (entry.draft && entry.isDraftSent !== isSent) throw new SpokenError(() => t.sessions.anotherTextIsAlreadyWaiting);
        entry.draft = [entry.draft, text].filter(Boolean).join('\n\n');
        entry.isDraftSent = isSent;
        this.listeners.onChange();
    }

    master(): OpenTerminal | undefined {
        return this.list().find((info) => info.role === 'master');
    }

    /** The window whose process is in the list. */
    ownerOf(isOwner: (pid: number) => boolean): string | undefined {
        return [...this.entries].find(([, entry]) => entry.pty && isOwner(entry.pty.pid))?.[0];
    }

    send(id: string, text: string): boolean {
        const entry = this.entries.get(id);
        const pty = entry?.pty;
        if (!pty) return false;
        entry.hasInput = true;
        entry.enteredAt = 0;
        pty.write(asPaste(text));
        // Claude Code needs a moment until the pasted text is in the input.
        setTimeout(() => {
            entry.enteredAt = Date.now();
            pty.write('\r');
        }, 250);
        return true;
    }

    /** `/clear` and `/resume` change the session in the same window, the process id stays. */
    followSessions(live: LiveSession[]): void {
        const ofPid = new Map(live.map((session) => [session.pid, session]));
        let changed = false;
        for (const entry of this.entries.values()) {
            const session = entry.pty && ofPid.get(entry.pty.pid);
            const current = session?.sessionId;
            // If Claude Code asks something when resuming, the text would otherwise become the answer.
            entry.isReady = session !== undefined && session.status !== 'waiting';
            if (session) entry.hasReported = true;
            if (session) this.noteSent(entry, session);
            entry.status = session?.status ?? '';
            if (entry.isReady && entry.draft) this.insertDraft(entry);
            if (entry.info.kind !== 'claude' || !current || current === entry.info.sessionId) continue;
            entry.info = { ...entry.info, sessionId: current };
            changed = true;
        }
        if (changed) this.listeners.onChange();
    }

    private insertDraft(entry: Entry): void {
        const { draft = '', isDraftSent } = entry;
        entry.draft = undefined;
        entry.isDraftSent = false;
        // It is only pasted in a moment, but the place is taken.
        entry.hasInput = true;
        entry.enteredAt = 0;
        this.listeners.onChange();
        setTimeout(() => (isDraftSent ? this.send(entry.info.id, draft) : this.paste(entry, draft)), DRAFT_DELAY);
    }

    ofSession(sessionId: string): OpenTerminal | undefined {
        return this.list().find((info) => info.sessionId === sessionId);
    }

    close(id: string): void {
        const inside = [...this.entries.values()].filter(({ info }) => info.belongsTo === id).map(({ info }) => info.id);
        for (const each of [id, ...inside]) {
            this.entries.get(each)?.pty?.kill();
            this.entries.delete(each);
        }
        this.listeners.onChange();
    }

    stopAll(): void {
        for (const entry of this.entries.values()) entry.pty?.kill();
    }
}
