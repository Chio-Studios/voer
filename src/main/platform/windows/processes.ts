import { freemem, totalmem } from 'node:os';
import { win32 } from 'node:path';
import { type Fields, isFields, textOf } from '../../lib/fields.ts';
import type { ProcessInfo } from '../../system/processes.ts';
import type { Listener, Load, Places } from '../platform.ts';
import { runsServer } from '../../projects/services.ts';
import { isEditor } from './editors.ts';
import { ask } from './helper.ts';

/** Program without folder and `.exe`, then the arguments, so that the same rules recognize it as on the Mac. */
export function shortCommand(name: string, line: string): string {
    const program = name.replace(/\.exe$/i, '');
    const at = line.toLowerCase().indexOf(name.toLowerCase());
    const quoted = /^"[^"]*"/.exec(line)?.[0].length;
    const end = quoted ?? (at >= 0 ? at + name.length : (/^\S*/.exec(line)?.[0].length ?? 0));
    return `${program} ${line.slice(end).trim()}`.trim();
}

const num = (value: unknown) => (typeof value === 'number' ? value : 0);

/** Windows gives a number again as soon as a process is gone. A parent younger than its child is a stranger. */
export function readList(answer: unknown[], now = Date.now()): Map<number, ProcessInfo> {
    const entries = answer.filter(isFields);
    const started = new Map(entries.map((entry) => [num(entry.pid), num(entry.started)]));
    return new Map(
        entries.map((entry) => {
            const [pid, ppid, since] = [num(entry.pid), num(entry.ppid), num(entry.started)];
            const isParent = started.has(ppid) && ppid !== pid && (started.get(ppid) ?? 0) <= since;
            return [pid, { pid, ppid: isParent ? ppid : 0, seconds: since > 0 ? Math.max(0, Math.round((now - since) / 1000)) : 0, command: shortCommand(textOf(entry.name), textOf(entry.line)) }];
        }),
    );
}

let latest: Promise<Fields[]> | undefined;
let askedAt = 0;
const FRESH = 1500;

/** Load and services ask almost at the same time. */
function current(): Promise<Fields[]> {
    if (latest && Date.now() - askedAt < FRESH) return latest;
    askedAt = Date.now();
    latest = ask('processes').then((answer) => answer.filter(isFields));
    latest.catch(() => (latest = undefined));
    return latest;
}

export const list = async () => readList(await current());

let before = { at: 0, times: new Map<number, number>() };

/** Windows only counts the time since the start of a process, so the load comes from the difference. */
export async function load(): Promise<Load> {
    const entries = await current();
    const known = readList(entries);
    const now = Date.now();
    const times = new Map(entries.map((entry) => [num(entry.pid), num(entry.time)]));
    const passed = before.at > 0 ? now - before.at : 0;
    const processes = entries.map((entry) => {
        const pid = num(entry.pid);
        const used = num(entry.time) - (before.times.get(pid) ?? num(entry.time));
        const { ppid = 0, command = '' } = known.get(pid) ?? {};
        return { pid, ppid, memory: num(entry.memory), cpu: passed > 0 ? Math.max(0, (100 * used) / passed) : 0, command };
    });
    before = { at: now, times };
    // The idle process stands for everything that is not used.
    return { processes: processes.filter(({ pid }) => pid !== 0), memoryUsed: totalmem() - freemem(), swapUsed: 0 };
}

export function readListeners(answer: unknown[], processes: Map<number, ProcessInfo>): Listener[] {
    const found = new Map<number, Listener>();
    for (const entry of answer.filter(isFields)) {
        const [pid, port] = [num(entry.pid), num(entry.port)];
        if (port >= 1024 && !found.has(port)) found.set(port, { pid, port, command: processes.get(pid)?.command.split(' ')[0] ?? '' });
    }
    return [...found.values()];
}

export async function listeners(): Promise<Listener[]> {
    const [answer, processes] = await Promise.all([ask('listeners'), list()]);
    return readListeners(answer, processes);
}

const plain = (text: string) => text.replaceAll('/', '\\').toLowerCase();

/**
 * No command of Windows says in which folder a process runs. But dev servers name their project in the command line, or they
 * hang on one of our terminals or on a session.
 */
export function guessFolder(pid: number, { processes, projects, started }: Places): string | undefined {
    const longest = [...projects].sort((a, b) => b.length - a.length);
    const seen = new Set<number>();
    for (let current = processes.get(pid); current && !seen.has(current.pid); current = processes.get(current.ppid)) {
        seen.add(current.pid);
        const line = `${plain(current.command)} `;
        const project = longest.find((path) => [' ', '\\', '"', "'"].some((end) => line.includes(plain(path) + end)));
        const place = project ?? started.get(current.pid);
        if (place) return win32.normalize(place);
    }
    return undefined;
}

/**
 * The folder is only a guess, and ending a process on Windows leaves it no time to save anything. So it has to look like a server
 * or hang on one of our terminals or a session, and an editor never counts, nor what it has started for itself.
 */
export function isServer(pid: number, { processes, started }: Places): boolean {
    const seen = new Set<number>();
    for (let current = processes.get(pid); current && !seen.has(current.pid); current = processes.get(current.ppid)) {
        if (isEditor(current.command)) return false;
        if (runsServer(current.command) || started.has(current.pid)) return true;
        seen.add(current.pid);
    }
    return false;
}

export async function folders(pids: number[], places: Places): Promise<Map<number, string>> {
    return new Map(pids.flatMap((pid): [number, string][] => {
        const folder = guessFolder(pid, places);
        return folder ? [[pid, folder]] : [];
    }));
}
