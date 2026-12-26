import { spawn, type ChildProcess } from 'node:child_process';
import type { CommandRun } from '../../shared/widgets.ts';
import { plainOutput } from '../claude/background.ts';
import { loginShell } from '../lib/tools.ts';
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
        // The login shell brings the PATH but ignores SIGTERM. So it hands over to a plain shell,
        // and everything runs in a group of its own, so that stopping also ends what the command itself started.
        const child = spawn(loginShell(), ['-lic', 'exec /bin/zsh -c "$1" >&3 2>&3 3>&-', 'command', command], { cwd, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
        const current: CommandRun = { key, state: 'running', startedAt: Date.now(), endedAt: 0, output: '' };
        this.children.set(key, child);
        this.runs.set(key, current);
        const add = (data: Buffer) => {
            current.output = (current.output + data.toString('utf8')).slice(-MOST);
            this.report();
        };
        // What the person's own shell reports at startup does not belong to the command, so it has a channel of its own.
        child.stdio[3]?.on('data', add);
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
        const group = -child.pid;
        process.kill(group, 'SIGTERM');
        setTimeout(() => this.children.get(key) === child && process.kill(group, 'SIGKILL'), PATIENCE).unref();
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
