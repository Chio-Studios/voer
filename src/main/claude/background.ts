import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import type { BackgroundShell, Service } from '../../shared/types.ts';
import type { LiveSession } from './live-sessions.ts';
import { descendants, shellCommand, type ProcessInfo } from '../system/processes.ts';
import { platform } from '../platform/index.ts';
import type { RawSummary } from '../transcripts/transcript-parser.ts';
import { t } from '../../texts/index.ts';

const COMPARED = 160;
const TAIL = 40_000;
const flat = (command: string) => command.replace(/\s+/g, ' ').trim().slice(0, COMPARED);

/** Short name for a command without a description: without the change of folder before it. */
export function commandLabel(command: string): string {
    const last = command.replace(/^(?:cd\s+\S+\s*(?:&&|;)\s*)+/, '').replace(/\s+/g, ' ').trim();
    return (last || command).slice(0, 90);
}

/**
 * What the running Claude windows keep alive in the background. Read from the real processes, because a shell
 * survives `/clear` while its start is in the old transcript.
 */
export function backgroundShells(processes: Map<number, ProcessInfo>, live: LiveSession[], sessions: RawSummary[], services: Service[]): BackgroundShell[] {
    const started = sessions.flatMap((session) => session.waits.shells).map((entry) => ({ ...entry, key: flat(entry.command) }));
    return live.flatMap(({ pid: owner, sessionId }) => {
        const foreground = new Set(sessions.find((session) => session.id === sessionId)?.foreground.map(flat));
        return [...processes.values()].flatMap((entry): BackgroundShell[] => {
            const command = entry.ppid === owner ? shellCommand(entry.command) : undefined;
            if (!command || foreground.has(flat(command))) return [];
            const startedAt = Date.now() - entry.seconds * 1000;
            // The same command may be running several times.
            const known = started.filter((start) => start.key === flat(command)).sort((a, b) => Math.abs(a.at - startedAt) - Math.abs(b.at - startedAt))[0];
            const family = new Set([entry.pid, ...descendants(processes, entry.pid)]);
            return [
                {
                    pid: entry.pid,
                    sessionId,
                    label: known?.label || commandLabel(command),
                    command: command.slice(0, 2000),
                    startedAt,
                    ports: services.filter((service) => family.has(service.pid)).map((service) => service.port),
                    output: known?.output ?? '',
                    ...(known ? { taskId: known.id } : {}),
                },
            ];
        });
    });
}

/** Output as plain text: no color codes, no window titles, overwritten lines as lines of their own. */
export const plainOutput = (text: string) => text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[\d;?]*[ -/]*[@-~]/g, '').replace(/\x1b[=>()][A-Z0-9]?/g, '').replace(/\r+\n/g, '\n').replace(/\r/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');

/** The end of the output, without color codes. Only files that Claude Code itself creates for its shells. */
export function readOutput(path: string): string {
    const real = realpathSync(path);
    if (!platform.claude.isOutput(real)) throw new Error(t.sessions.noOutputFileFromClaude);
    const { size } = statSync(real);
    const length = Math.min(size, TAIL);
    const data = Buffer.alloc(length);
    const file = openSync(real, 'r');
    try {
        readSync(file, data, 0, length, size - length);
    } finally {
        closeSync(file);
    }
    return plainOutput(data.toString('utf8'));
}

/** Ends a background shell along with everything it started. */
export function stopShell(processes: Map<number, ProcessInfo>, shell: BackgroundShell): void {
    const entry = processes.get(shell.pid);
    if (!entry || shellCommand(entry.command)?.slice(0, 2000) !== shell.command) throw new Error(t.sessions.thisShellIsNoLonger);
    for (const pid of [...descendants(processes, shell.pid).reverse(), shell.pid]) {
        try {
            process.kill(pid, 'SIGTERM');
        } catch {
            continue;
        }
    }
}
