import { run } from '../lib/run.ts';

export interface ProcessInfo {
    pid: number;
    ppid: number;
    seconds: number;
    command: string;
}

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

export const readProcesses = async () => parseProcesses(await run('/bin/ps', ['-axo', 'pid=,ppid=,etime=,command=']));

const WRAPPER = /shell-snapshots\/[\s\S]*?&& (?:\\builtin )?eval '([\s\S]*)' (?:\\)?< ?\/dev\/null/;

/** The actual command from the wrapper in which Claude Code starts a shell; `undefined` if it is none. */
export function shellCommand(command: string): string | undefined {
    const inner = WRAPPER.exec(command)?.[1];
    return inner
        ?.replace(/'"'"'|'\\''/g, "'")
        .replace(/\\012/g, '\n')
        .trim();
}

export function descendants(processes: Map<number, ProcessInfo>, root: number): number[] {
    const children = Map.groupBy(processes.values(), (entry) => entry.ppid);
    const found: number[] = [];
    const queue = [root];
    for (let pid = queue.shift(); pid !== undefined; pid = queue.shift()) {
        for (const child of children.get(pid) ?? []) {
            if (found.includes(child.pid)) continue;
            found.push(child.pid);
            queue.push(child.pid);
        }
    }
    return found;
}
