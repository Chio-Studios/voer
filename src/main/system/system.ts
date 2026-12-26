import { statfs } from 'node:fs/promises';
import { cpus, totalmem } from 'node:os';
import type { LoadGroup, SystemLoad } from '../../shared/system.ts';
import type { Service, SessionSummary } from '../../shared/types.ts';
import type { LiveSession } from '../claude/live-sessions.ts';
import { run } from '../lib/run.ts';
import { t } from '../../texts/index.ts';

const SHOWN = 12;

export interface LoadProcess {
    pid: number;
    ppid: number;
    memory: number;
    cpu: number;
    command: string;
}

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

interface Known {
    live: LiveSession[];
    sessions: SessionSummary[];
    services: Service[];
    projectName: (repo: string) => string;
    cores: number;
}

/** Virtual machines run under a system name, on this Mac Docker or a similar app starts them. */
const NAMES: Record<string, string> = { get 'com.apple.Virtualization.VirtualMachine'() { return t.computer.virtualMachineDocker; } };

function programOf(command: string): string {
    const app = /\/([^/]+)\.app\//.exec(command)?.[1];
    if (app) return app;
    const path = /^(\/.*?)(?=\s+-|\s+\/|$)/.exec(command)?.[1] ?? command.split(' ')[0] ?? command;
    const name = path.split('/').at(-1) ?? path;
    return NAMES[name] ?? name;
}

/** Groups processes into what people recognize: session, dev server or program. */
export function groupLoad(processes: LoadProcess[], { live, sessions, services, projectName, cores }: Known): LoadGroup[] {
    const owners = new Map<number, string>();
    for (const service of services) if (service.isDev) owners.set(service.pid, t.computer.devServer(projectName(service.repo)));
    for (const { pid, sessionId } of live) owners.set(pid, `Claude: ${sessions.find((session) => session.id === sessionId)?.title ?? 'Session'}`);
    const byPid = new Map(processes.map((entry) => [entry.pid, entry]));
    const labelOf = (entry: LoadProcess): string => {
        const seen = new Set<number>();
        for (let current: LoadProcess | undefined = entry; current && !seen.has(current.pid); current = byPid.get(current.ppid)) {
            const owner = owners.get(current.pid);
            if (owner) return owner;
            seen.add(current.pid);
        }
        return programOf(entry.command);
    };
    const groups = new Map<string, LoadGroup>();
    for (const entry of processes) {
        const label = labelOf(entry);
        const group = groups.get(label) ?? { label, cpu: 0, memory: 0 };
        groups.set(label, { label, cpu: group.cpu + entry.cpu / cores, memory: group.memory + entry.memory });
    }
    const all = [...groups.values()];
    const top = (key: 'cpu' | 'memory') => [...all].sort((a, b) => b[key] - a[key]).slice(0, SHOWN);
    return [...new Set([...top('memory'), ...top('cpu')])].map((group) => ({ ...group, cpu: Math.round(group.cpu * 10) / 10 }));
}

/** Load between two measurements; a single look would show the average since boot. */
export class SystemReader {
    private last = this.times();

    async read(known: Omit<Known, 'cores'>): Promise<SystemLoad> {
        const [processes, vmStat, swap, disk] = await Promise.all([run('/bin/ps', ['-axo', 'pid=,ppid=,rss=,pcpu=,command=']), run('/usr/bin/vm_stat', []), run('/usr/sbin/sysctl', ['-n', 'vm.swapusage']), statfs('/System/Volumes/Data').catch(() => statfs('/'))]);
        const now = this.times();
        const total = now.total - this.last.total;
        const cpu = total > 0 ? 100 * (1 - (now.idle - this.last.idle) / total) : 0;
        this.last = now;
        return { cpu: Math.round(cpu), memoryUsed: parseMemory(vmStat), memoryTotal: totalmem(), swapUsed: parseSwap(swap), diskFree: disk.bavail * disk.bsize, diskTotal: disk.blocks * disk.bsize, groups: groupLoad(parseLoad(processes), { ...known, cores: cpus().length }) };
    }

    private times(): { idle: number; total: number } {
        const all = cpus().map(({ times }) => times);
        return { idle: all.reduce((sum, times) => sum + times.idle, 0), total: all.reduce((sum, times) => sum + times.user + times.nice + times.sys + times.irq + times.idle, 0) };
    }
}
