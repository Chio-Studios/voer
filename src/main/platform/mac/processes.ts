import type { ProcessInfo } from '../../system/processes.ts';
import type { LoadProcess } from '../../system/system.ts';
import type { Listener, Load, Places } from '../platform.ts';
import { run } from '../../lib/run.ts';

const LSOF = '/usr/sbin/lsof';

/** Running time from `ps`: `[[days-]hours:]minutes:seconds`. */
export function elapsedSeconds(text: string): number {
    const [, days = '0', rest = '0'] = /^(?:(\d+)-)?(.*)$/.exec(text) ?? [];
    return rest.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) + Number(days) * 86_400;
}

export function parseProcesses(output: string): Map<number, ProcessInfo> {
    const found = new Map<number, ProcessInfo>();
    for (const line of output.split('\n')) {
        const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
        if (match) found.set(Number(match[1]), { pid: Number(match[1]), ppid: Number(match[2]), seconds: elapsedSeconds(match[3] ?? ''), command: match[4] ?? '' });
    }
    return found;
}

export const list = async () => parseProcesses(await run('/bin/ps', ['-axo', 'pid=,ppid=,etime=,command=']));

export function parseLoad(output: string): LoadProcess[] {
    return output.split('\n').flatMap((line) => {
        const [, pid, ppid, rss, cpu, command] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.,]+)\s+(.*)$/.exec(line) ?? [];
        return command === undefined ? [] : [{ pid: Number(pid), ppid: Number(ppid), memory: Number(rss) * 1024, cpu: Number(cpu?.replace(',', '.')), command }];
    });
}

/** Used memory as in Activity Monitor: apps, wired and compressed, without the file cache. */
export function parseMemory(vmStat: string): number {
    const page = Number(/page size of (\d+)/.exec(vmStat)?.[1] ?? 16_384);
    const pages = (name: string) => Number(new RegExp(`${name}:\\s+(\\d+)`).exec(vmStat)?.[1] ?? 0);
    return (pages('Anonymous pages') - pages('Pages purgeable') + pages('Pages wired down') + pages('Pages occupied by compressor')) * page;
}

export const parseSwap = (text: string) => Number(/used = ([\d.,]+)M/.exec(text)?.[1]?.replace(',', '.') ?? 0) * 1024 * 1024;

export async function load(): Promise<Load> {
    const [processes, vmStat, swap] = await Promise.all([run('/bin/ps', ['-axo', 'pid=,ppid=,rss=,pcpu=,command=']), run('/usr/bin/vm_stat', []), run('/usr/sbin/sysctl', ['-n', 'vm.swapusage'])]);
    return { processes: parseLoad(processes), memoryUsed: parseMemory(vmStat), swapUsed: parseSwap(swap) };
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

export const listeners = async () => parseListeners(await run(LSOF, ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn'], { accept: [1] }));

export async function folders(pids: number[], { home }: Places): Promise<Map<number, string>> {
    const found = parseFolders(await run(LSOF, ['-a', '-p', pids.join(','), '-d', 'cwd', '-F', 'pn'], { accept: [1] }));
    return new Map([...found].filter(([, folder]) => folder.startsWith(`${home}/`) && !folder.startsWith(`${home}/Library/`)));
}
