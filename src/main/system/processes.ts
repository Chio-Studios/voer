import { platform } from '../platform/index.ts';

export interface ProcessInfo {
    pid: number;
    ppid: number;
    seconds: number;
    command: string;
}

export const readProcesses = () => platform.processes.list();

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
