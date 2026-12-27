import type { ChildProcess } from 'node:child_process';
import type { CommandRun } from '../../shared/widgets.ts';
import { plainOutput } from '../claude/background.ts';
import { platform } from '../platform/index.ts';
import { t } from '../../texts/index.ts';

const MOST = 20_000;
/** How long a command may clean up after being stopped. */
const PATIENCE = 4000;

/** Commands from custom widgets: run in the background, only the end of the output is kept. */
export class Commands {
    private readonly runs = new Map<string, CommandRun>();
    private readonly stopped = new Set<string>();
    private readonly children = new Map<string, ChildProcess>();
    private readonly onChange: (runs: CommandRun[]) => void;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(onChange: (runs: CommandRun[]) => void) {
        this.onChange = onChange;
    }

    start(key: string, command: string, cwd: string): void {
        if (this.children.has(key)) throw new Error(t.computer.thisCommandIsAlreadyRunning);
        const { child, output } = platform.shell.background(command, cwd);
        const current: CommandRun = { key, state: 'running', startedAt: Date.now(), endedAt: 0, output: '' };
        this.children.set(key, child);
        this.runs.set(key, current);
        const add = (data: Buffer) => {
            current.output = (current.output + data.toString('utf8')).slice(-MOST);
            this.report();
        };
        for (const stream of output) stream?.on('data', add);
        const end = (state: 'ok' | 'failed' | 'stopped') => {
            if (!this.children.delete(key)) return;
            Object.assign(current, { state, endedAt: Date.now() });
            this.report();
        };
        child.on('error', (error) => {
            current.output += error.message;
            end('failed');
        });
        child.on('close', (code) => end(this.stopped.delete(key) ? 'stopped' : code === 0 ? 'ok' : 'failed'));
        this.report();
    }

    stop(key: string): void {
        const child = this.children.get(key);
        if (!child?.pid) return;
        this.stopped.add(key);
        platform.shell.endBackground(child, false);
        setTimeout(() => this.children.get(key) === child && platform.shell.endBackground(child, true), PATIENCE).unref();
    }

    stopAll(): void {
        for (const key of this.children.keys()) {
            try {
                this.stop(key);
            } catch {
                continue;
            }
        }
    }

    private report(): void {
        this.timer ??= setTimeout(() => {
            this.timer = undefined;
            this.onChange([...this.runs.values()].map((entry) => ({ ...entry, output: plainOutput(entry.output) })));
        }, 250);
    }
}
