import { type Fields, isFields } from '../lib/fields.ts';

export interface StartedShell {
    /** Claude Code's own id for it, the end is reported under the same one. */
    id: string;
    kind: 'command' | 'monitor';
    at: number;
    command: string;
    label: string;
    output: string;
    /** The latest a monitor runs. */
    endsBy?: number;
}

export interface Wakeup {
    id: string;
    label: string;
    at: number;
    dueAt: number;
}

export interface WaitEnd {
    state: 'ok' | 'failed' | 'cancelled';
    at: number;
}

/** What a transcript says about waiting. An end may be in a different transcript than its start, `/clear` separates them. */
export interface Waits {
    shells: StartedShell[];
    wakeup?: Wakeup;
    /** When one last went off, after `/clear` in the new transcript. */
    wokenAt?: number;
    /** When Claude last took one back. */
    unplannedAt?: number;
    ends: Record<string, WaitEnd>;
    /** The last report per id. */
    words: Record<string, string>;
}

export const NO_WAITS: Waits = { shells: [], ends: {}, words: {} };

const MAX_SHELLS = 15;
const MAX_ENDS = 40;
const MAX_WORDS = 200;
const OUTPUT_FILE = /((?:\/(?:private\/)?tmp\/claude-\d+\/\S+?|[A-Za-z]:\\[^\n]+?\\claude(?:-\d+)?\\\S+?)[\\/]tasks[\\/]([\w-]+)\.output)/;
const MONITOR = /^Monitor started \(task ([\w-]+)(?:, expires in (\d+)([smh]))?/;
const UNITS: Record<string, number> = { s: 1000, m: 60_000, h: 3600_000 };
const DUE = /^Next wakeup scheduled for .*?\(in (\d+)s\)/;
const NOTIFICATION = /<task-notification>[\s\S]*?<\/task-notification>/g;
const ENDS: Record<string, WaitEnd['state']> = { completed: 'ok', failed: 'failed', killed: 'cancelled', stopped: 'cancelled' };

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const inside = (block: string, tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(block)?.[1]?.trim() ?? '';

/** Notifications come as a message of their own. Inside a command or an answer the same words mean nothing. */
function notificationIn(entry: Fields): string {
    if (entry.type === 'queue-operation') return text(entry.content);
    if (entry.type === 'attachment' && isFields(entry.attachment)) return entry.attachment.commandMode === 'task-notification' ? text(entry.attachment.prompt) : '';
    return entry.type === 'user' && isFields(entry.message) ? text(entry.message.content) : '';
}

const lastOf = <T>(entries: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(entries).slice(-MAX_ENDS));

/** Collects from a transcript what Claude is waiting for and how it ended. */
export class WaitReader {
    private readonly open = new Map<string, Omit<StartedShell, 'id' | 'output'>>();
    private readonly openWakeups = new Map<string, { label: string; isStop: boolean }>();
    private readonly shells: StartedShell[] = [];
    private readonly ends: Record<string, WaitEnd> = {};
    private readonly words: Record<string, string> = {};
    private wakeup: Wakeup | undefined;
    private wokenAt = 0;
    private unplannedAt = 0;

    /** Commands whose result Claude is currently waiting for. */
    get foreground(): string[] {
        return [...this.open.values()].filter((entry) => entry.kind === 'command').map((entry) => entry.command);
    }

    waits(): Waits {
        return { shells: this.shells.slice(-MAX_SHELLS), ...(this.wakeup ? { wakeup: this.wakeup } : {}), ...(this.wokenAt ? { wokenAt: this.wokenAt } : {}), ...(this.unplannedAt ? { unplannedAt: this.unplannedAt } : {}), ends: lastOf(this.ends), words: lastOf(this.words) };
    }

    start(tool: string, id: string, input: Fields, at: number): void {
        if (tool === 'Bash' || tool === 'Monitor') this.open.set(id, { kind: tool === 'Bash' ? 'command' : 'monitor', at, command: text(input.command).slice(0, 400), label: text(input.description) });
        if (tool === 'ScheduleWakeup') this.openWakeups.set(id, { label: text(input.reason), isStop: input.stop === true });
    }

    finish(id: string, words: string, isError: boolean, at: number): void {
        const shell = this.open.get(id);
        this.open.delete(id);
        if (shell) this.keepShell(shell, words);
        const wakeup = this.openWakeups.get(id);
        this.openWakeups.delete(id);
        if (!wakeup || isError) return;
        const seconds = Number(DUE.exec(words)?.[1]);
        // There is only ever one: a new one replaces the one before, stopping takes it away.
        if (wakeup.isStop) this.unplannedAt = at;
        else if (seconds) this.wakeup = { id, label: wakeup.label, at, dueAt: at + seconds * 1000 };
    }

    stop(id: string, at: number): void {
        this.ends[id] = { state: 'cancelled', at };
    }

    read(entry: Fields): void {
        const at = Date.parse(text(entry.timestamp)) || 0;
        if (entry.type === 'system' && entry.subtype === 'scheduled_task_fire' && entry.taskKind === 'loop') this.wokenAt = at;
        const message = notificationIn(entry).trimStart();
        if (!message.startsWith('<task-notification>')) return;
        for (const [block] of message.matchAll(NOTIFICATION)) this.readNotification(block, at);
    }

    private readNotification(block: string, at: number): void {
        const id = inside(block, 'task-id');
        const event = inside(block, 'event');
        const state = ENDS[inside(block, 'status')];
        if (!id) return;
        if (event) this.words[id] = event.replace(/\s+/g, ' ').slice(0, MAX_WORDS);
        // The same message is in the transcript several times, the first one has the right time.
        if (state) this.ends[id] ??= { state, at };
    }

    private keepShell(shell: Omit<StartedShell, 'id' | 'output'>, words: string): void {
        if (shell.kind === 'monitor') {
            const [, id, amount, unit = ''] = MONITOR.exec(words) ?? [];
            if (id) this.shells.push({ ...shell, id, output: '', ...(amount ? { endsBy: shell.at + Number(amount) * (UNITS[unit] ?? 0) } : {}) });
            return;
        }
        const [, output, id] = /running in background|moved to the background/.test(words) ? (OUTPUT_FILE.exec(words) ?? []) : [];
        if (output && id) this.shells.push({ ...shell, id, output });
    }
}
