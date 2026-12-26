import { HOME } from './store.ts';
import { run } from '../lib/run.ts';
import { descendants, parseProcesses, type ProcessInfo } from '../system/processes.ts';
import { SWAP_ARGUMENT } from './swap.ts';

/** How long the processes may clean up before they are ended for good. Databases and virtual machines need more than a moment. */
const PATIENCE = 20_000;
const LAST_LOOKS = 1000;
const LOOK_EVERY = 200;

/**
 * macOS puts everything an app starts into one group (“coalition”), even what detaches itself, and shows the app as open
 * until the group is empty. No command prints it, so the scripting language of macOS asks the system library.
 * PROC_PIDCOALITIONINFO is 20, the first eight of 40 bytes are the group.
 */
const ASK_GROUPS = `
ObjC.import('Foundation');
ObjC.bindFunction('proc_pidinfo', ['int', ['int', 'int', 'unsigned long long', 'void *', 'int']]);
function run(pids) {
    return pids.map((pid) => {
        const info = $.NSMutableData.dataWithLength(40);
        const size = $.proc_pidinfo(Number(pid), 20, 0, info.mutableBytes, 40);
        return pid + ' ' + (size > 0 ? ObjC.unwrap(info.base64EncodedStringWithOptions(0)).slice(0, 10) : '-');
    }).join('\\n');
}`;

export function sameGroup(output: string, own: number): number[] {
    const groups = new Map(output.split('\n').map((line) => line.split(' ')).map(([pid, group]) => [Number(pid), group]));
    const wanted = groups.get(own);
    return !wanted || wanted === '-' ? [] : [...groups].flatMap(([pid, group]) => (group === wanted ? [pid] : []));
}

/**
 * Only an app that macOS itself started has a group of its own. Started from a terminal it shares the group of that
 * terminal's app, and ending that would hit the sessions of someone else.
 */
export const hasOwnGroup = (services: string, own: number) => services.split('\n').some((line) => line.startsWith(`${own}\t`) && line.split('\t')[2]?.startsWith('application.'));

const INSTALLED = ['/Applications/', `${HOME}/Applications/`];
const PROGRAM = /^((?:[^/]+\/)?[^/]+\.app\/)Contents\/MacOS\//;

/**
 * The folder of an installed app if this is its window, for example after `webstorm .`. Command line tools inside an app,
 * like those of Xcode, are somewhere else in it. A browser without a window belongs to whoever controls it.
 */
function installedApp(command: string): string | undefined {
    const place = INSTALLED.find((folder) => command.startsWith(folder));
    const app = place && PROGRAM.exec(command.slice(place.length))?.[1];
    return app && !/ --headless\b/.test(command) ? place + app : undefined;
}

/** What belongs to the person and not to us: installed apps among ours, with everything they have started themselves. */
function otherApps(processes: Map<number, ProcessInfo>, ours: number[], contents: string): number[] {
    const candidates = ours.flatMap((pid) => processes.get(pid) ?? []);
    const windows = candidates.filter(({ command }) => !command.startsWith(contents) && installedApp(command));
    const folders = [...new Set(windows.map(({ command }) => installedApp(command)))];
    const helpers = candidates.filter(({ command }) => !/ --headless\b/.test(command) && folders.some((folder) => folder && command.startsWith(`${folder}Contents/Frameworks/`)));
    return [...windows, ...helpers].flatMap(({ pid }) => [pid, ...descendants(processes, pid)]);
}

/** Without the helpers of Electron and of macOS, they end together with the app, and without the swap for a new version. */
export function pickLeftovers(processes: Map<number, ProcessInfo>, group: number[], { pid: own, contents }: { pid: number; contents: string }): number[] {
    const ours = [...new Set([...group, ...descendants(processes, own)])];
    const swaps = [...processes.values()].filter(({ command }) => command.includes(` ${SWAP_ARGUMENT}`)).map(({ pid }) => pid);
    const spared = new Set([own, ...otherApps(processes, ours, contents), ...swaps, ...swaps.flatMap((pid) => descendants(processes, pid))]);
    return ours.filter((pid) => {
        const command = processes.get(pid)?.command;
        return command !== undefined && !spared.has(pid) && !command.startsWith(contents) && !/^\/(?:System|Library)\/\S*\.xpc\//.test(command);
    });
}

export interface LeftoverSteps {
    look: () => Promise<number[]>;
    kill: (pid: number, signal: NodeJS.Signals) => void;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
}

async function askGroup(pids: number[]): Promise<number[]> {
    if (!hasOwnGroup(await run('/bin/launchctl', ['list']), process.pid)) return [];
    return sameGroup(await run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', ASK_GROUPS, ...pids.map(String)]), process.pid);
}

/** `contents` is the folder `Contents` of the running app. If macOS doesn't name the group, the descendants still count. */
export function leftoverSteps(contents: string): LeftoverSteps {
    const known = new Map<number, string>();
    return {
        look: async () => {
            const processes = parseProcesses(await run('/bin/ps', ['-axo', 'pid=,ppid=,etime=,command=']));
            const group = await askGroup([...processes.keys()]).catch(() => []);
            // `ps` lists itself too.
            const found = pickLeftovers(processes, group, { pid: process.pid, contents }).filter((pid) => !processes.get(pid)?.command.startsWith('/bin/ps -axo'));
            for (const pid of found) known.set(pid, processes.get(pid)?.command ?? '');
            // Whoever loses its parent while quitting is still one of ours.
            return [...known].flatMap(([pid, command]) => (processes.get(pid)?.command === command ? [pid] : []));
        },
        kill: (pid, signal) => void process.kill(pid, signal),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        now: () => Date.now(),
    };
}

/** Ends everything the app has started and waits until it is really gone. Returns what could not be ended. */
export async function endLeftovers({ look, kill, sleep, now }: LeftoverSteps): Promise<number[]> {
    const begun = now();
    const asked = new Set<number>();
    for (;;) {
        const left = await look();
        const waited = now() - begun;
        if (left.length === 0 || waited > PATIENCE + LAST_LOOKS) return left;
        for (const pid of left) {
            const isFinal = waited > PATIENCE;
            if (asked.has(pid) && !isFinal) continue;
            asked.add(pid);
            try {
                kill(pid, isFinal ? 'SIGKILL' : 'SIGTERM');
            } catch {
                continue;
            }
        }
        await sleep(LOOK_EVERY);
    }
}
