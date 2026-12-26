import { homedir } from 'node:os';
import type { Service } from '../../shared/types.ts';
import { repoOf } from './git.ts';
import type { ProcessInfo } from '../system/processes.ts';
import { run } from '../lib/run.ts';

const LSOF = '/usr/sbin/lsof';

interface Listener {
    pid: number;
    command: string;
    port: number;
}

/** Output of `lsof -F pcn`: per process `p` and `c`, below it one `n` line per address. */
export function parseListeners(output: string): Listener[] {
    const found = new Map<number, Listener>();
    let pid = 0;
    let command = '';
    for (const line of output.split('\n')) {
        const value = line.slice(1);
        if (line[0] === 'p') pid = Number(value);
        else if (line[0] === 'c') command = value;
        else if (line[0] === 'n') {
            const port = Number(/:(\d+)$/.exec(value)?.[1] ?? 0);
            if (port >= 1024 && !found.has(port)) found.set(port, { pid, command, port });
        }
    }
    return [...found.values()];
}

export function parseFolders(output: string): Map<number, string> {
    const folders = new Map<number, string>();
    let pid = 0;
    for (const line of output.split('\n')) {
        if (line[0] === 'p') pid = Number(line.slice(1));
        else if (line[0] === 'n') folders.set(pid, line.slice(1));
    }
    return folders;
}

interface Probe {
    title: string;
    isPage: boolean;
}

interface Seen {
    since: number;
    probe?: Probe;
    failures: number;
    /** It is not asked again before this. */
    nextAt: number;
}

const NO_PAGE: Probe = { isPage: false, title: '' };
const SETTLED_AFTER = 5000;
const RETRY_AFTER = 5000;
const MAX_RETRY = 5 * 60_000;
const seen = new Map<string, Seen>();
const keyOf = ({ pid, port }: Listener) => `${pid}:${port}`;

/** Asks once per service whether there is a page; an API does not belong in the preview. */
async function probe(listener: Listener, processes: Map<number, ProcessInfo>, now: number): Promise<Probe> {
    const { pid, port } = listener;
    const entry = seen.get(keyOf(listener)) ?? { since: now, failures: 0, nextAt: 0 };
    seen.set(keyOf(listener), entry);
    if (entry.probe) return entry.probe;
    const kind = serverKind(processes, pid);
    // An unexpected request confuses helper servers from test runs.
    if (kind === 'test' || (kind === 'unknown' && now - entry.since < SETTLED_AFTER) || now < entry.nextAt) return NO_PAGE;
    try {
        const response = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(4000), headers: { accept: 'text/html' } });
        const isPage = (response.headers.get('content-type') ?? '').includes('text/html');
        const title = isPage ? (/<title[^>]*>([^<]{1,120})/i.exec((await response.text()).slice(0, 200_000))?.[1]?.trim() ?? '') : '';
        entry.probe = { isPage, title };
        return entry.probe;
    } catch {
        entry.nextAt = now + Math.min(MAX_RETRY, RETRY_AFTER * 2 ** entry.failures++);
        return NO_PAGE;
    }
}

const CLAUDE = /^(?:\S*\/)?claude(?:\s|$)/;
const LAUNCHD = 1;
const SHELL = /^-?(?:\S*\/)?(?:z|ba|da)?sh(?:\s|$)/;
const TEST_RUN = /(?:^|[\s/(])(?:vitest|jest|mocha|playwright|cypress)(?=[\s/.)-]|$)|\s--test(?=[\s=]|$)|(?:^|[\s/])(?:npm|pnpm|yarn|bun)(?:\.c?js)?(?:\s-\S+)*(?:\s+run)?\s+test(?=[\s:]|$)/;
const DEV_RUN = /(?:^|[\s/(])(?:next|next-server|vite|vitepress|nuxt|astro|remix|webpack|parcel|storybook|expo|metro)(?=[\s/.)-]|$)|(?:^|[\s/])(?:npm|pnpm|yarn|bun)(?:\.c?js)?(?:\s-\S+)*(?:\s+run)?\s+(?:dev|start|serve|preview)(?=[\s:]|$)/;

/** What a server was started from, read from the process and its parents up to Claude Code. */
export function serverKind(processes: Map<number, ProcessInfo>, pid: number): 'test' | 'dev' | 'unknown' {
    const commands: string[] = [];
    const visited = new Set<number>();
    for (let current = processes.get(pid); current && !visited.has(current.pid) && !isClaude(current); current = processes.get(current.ppid)) {
        visited.add(current.pid);
        // The line of a shell often contains several commands, including ones that have nothing to do with the server.
        if (!SHELL.test(current.command)) commands.push(current.command);
    }
    if (commands.some((command) => TEST_RUN.test(command))) return 'test';
    return commands.some((command) => DEV_RUN.test(command)) ? 'dev' : 'unknown';
}

interface Surroundings {
    ownPid: number;
    processes: Map<number, ProcessInfo>;
    /** Projects whose services count as dev servers. */
    projects: Set<string>;
    now?: number;
    home?: string;
}

/** Dev servers run from a project and hang on a terminal. What macOS itself starts runs permanently. */
export function isDevServer(repo: string, process: ProcessInfo | undefined, projects: Set<string>): boolean {
    return projects.has(repo) && process !== undefined && process.ppid !== LAUNCHD;
}

/** Claude Code opens a port itself. Offered as a service, a session could be ended by accident. */
export const isClaude = (process: ProcessInfo | undefined) => process !== undefined && CLAUDE.test(process.command);

/** Open ports of processes running from a folder in the person's home. */
export async function readServices({ ownPid, processes, projects, now = Date.now(), home = homedir() }: Surroundings): Promise<Service[]> {
    const listeners = parseListeners(await run(LSOF, ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'], { accept: [1] })).filter((entry) => entry.pid !== ownPid && !isClaude(processes.get(entry.pid)));
    const open = new Set(listeners.map(keyOf));
    for (const key of seen.keys()) if (!open.has(key)) seen.delete(key);
    if (listeners.length === 0) return [];
    const pids = [...new Set(listeners.map((entry) => entry.pid))].join(',');
    const folders = parseFolders(await run(LSOF, ['-a', '-p', pids, '-d', 'cwd', '-F', 'pn'], { accept: [1] }));
    const own = listeners.filter(({ pid }) => {
        const folder = folders.get(pid) ?? '';
        return folder.startsWith(`${home}/`) && !folder.startsWith(`${home}/Library/`);
    });
    const services = await Promise.all(own.map(async (entry) => {
            const cwd = folders.get(entry.pid) ?? '';
            const repo = repoOf(cwd) ?? cwd;
            return { ...entry, cwd, repo, isDev: isDevServer(repo, processes.get(entry.pid), projects), ...(await probe(entry, processes, now)) };
        }),
    );
    return services.sort((a, b) => a.port - b.port);
}
