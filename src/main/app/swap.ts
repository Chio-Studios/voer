import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { APP_NAME } from '../../shared/product.ts';
import { RESUME_FILE } from '../claude/resume.ts';
import { isFields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import type { Release, UpdateState } from '../../shared/desk.ts';

export interface SwapPlan {
    /** The running app. */
    pid: number;
    /** Where the app is installed. */
    target: string;
    /** The new version. */
    next: string;
    data: string;
    /** `~/.claude/sessions` */
    sessions: string;
    /** Data folder from the environment, empty for the usual one. */
    env: string;
    /** Does not wait for working sessions, the person wanted it that way. */
    isNow?: boolean;
    /** From GitHub; missing for a version from the source folder. */
    release?: Release;
}

const OUTCOME = 'switch/outcome.json';

/** How the last swap ended. Valid once, for the first start afterwards. */
export function readOutcome(data: string): UpdateState['last'] {
    const path = join(data, OUTCOME);
    const saved = readJson(path);
    rmSync(path, { force: true });
    if (!isFields(saved)) return undefined;
    const release = readRelease(saved.release);
    return { isDone: saved.isDone === true, ...(release ? { release } : {}) };
}

function readRelease(value: unknown): Release | undefined {
    if (!isFields(value) || typeof value.version !== 'string') return undefined;
    return { version: value.version, notes: String(value.notes ?? ''), url: String(value.url ?? '') };
}

/** What touches the running system; tests bring their own. */
export interface SwapSteps {
    start: (bundle: string, env: string) => void;
    sleep: (ms: number) => Promise<void>;
    /** Last check of the new version right before the swap. */
    verify: (bundle: string) => void | Promise<void>;
}

const LOOK_EVERY = 5000;
const QUIET_ROUNDS = 5;
const PATIENCE = 3600_000;
const STAYS_UP = 15_000;
const KEPT = ['settings.json', 'terminals.json'];
/** Longer than the old app gives its processes to clean up (`leftovers.ts`), with room for slow answers of macOS. */
const QUIT_ROUNDS = 180;
export const SWAP_ARGUMENT = '--swap=';

export const systemSteps: SwapSteps = {
    start: (bundle, env) => {
        // `open` passes on the environment, a test folder of this process must not end up in the real app.
        const { VOER_DATA: _data, ...own } = process.env;
        execFileSync('/usr/bin/open', ['-n', bundle], { env: { ...own, ...(env ? { VOER_DATA: env } : {}) } });
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    verify: () => undefined,
};

function processes(): { pid: number; parent: number; command: string }[] {
    const lines = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,command='], { maxBuffer: 64 * 1024 * 1024 }).toString().split('\n');
    return lines.flatMap((line) => {
        const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
        return match ? [{ pid: Number(match[1]), parent: Number(match[2]), command: match[3] ?? '' }] : [];
    });
}

/** The app itself and its helpers. */
export const runningIn = (bundle: string) => processes().filter(({ command }) => command.startsWith(`${bundle}/Contents/MacOS/`)).map((entry) => entry.pid);

/** Is a Claude session working that this app has started? */
export function isWorking(pid: number, sessions: string): boolean {
    const parents = new Map(processes().map((entry) => [entry.pid, entry.parent]));
    const isOwn = (child: number) => {
        for (let current = child; current > 1; current = parents.get(current) ?? 0) if (current === pid) return true;
        return false;
    };
    if (!existsSync(sessions)) return false;
    return readdirSync(sessions).filter((name) => /^\d+\.json$/.test(name) && isOwn(Number.parseInt(name, 10))).some((name) => {
        const session = readJson(join(sessions, name));
        return !isFields(session) || session.status === 'busy';
    });
}

/** The app notes which windows are running. On quitting it marks all of them as paused, so this is read before. */
export function runningTerminals(data: string): string[] {
    const saved = readJson(join(data, 'terminals.json'));
    return Array.isArray(saved) ? saved.filter(isFields).flatMap((entry) => (entry.running === true && typeof entry.id === 'string' ? [entry.id] : [])) : [];
}

export async function waitForQuiet(pid: number, sessions: string, { sleep }: SwapSteps): Promise<boolean> {
    const end = Date.now() + PATIENCE;
    for (let quiet = 0; quiet < QUIET_ROUNDS; ) {
        if (Date.now() > end) return false;
        quiet = isWorking(pid, sessions) ? 0 : quiet + 1;
        await sleep(LOOK_EVERY);
    }
    return true;
}

export async function stopApp(pid: number, bundle: string, { sleep }: SwapSteps): Promise<boolean> {
    process.kill(pid, 'SIGTERM');
    for (let round = 0; round < QUIT_ROUNDS; round++) {
        if (!runningIn(bundle).includes(pid)) return true;
        await sleep(500);
    }
    return false;
}

/** First completely beside it, then in one step: there is never half an app in the place of the old one. */
export function placeApp(from: string, target: string): void {
    const beside = `${target}.new`;
    rmSync(beside, { recursive: true, force: true });
    execFileSync('/bin/cp', ['-R', from, beside]);
    rmSync(target, { recursive: true, force: true });
    renameSync(beside, target);
}

/** Starts it and lets the windows that were running before carry on. Does it stay up? */
export async function startApp(plan: Pick<SwapPlan, 'target' | 'data' | 'env'>, terminals: string[], { start, sleep }: SwapSteps): Promise<boolean> {
    // Written only now, because the app accepts the list for just a few minutes.
    writeFileSync(join(plan.data, RESUME_FILE), JSON.stringify({ at: Date.now(), terminals }));
    start(plan.target, plan.env);
    await sleep(STAYS_UP);
    return runningIn(plan.target).length > 0;
}

/**
 * Swaps the installed app for a new version: waits until none of its sessions is working, sets the old one aside,
 * starts the new one and brings the old one back if that fails. Runs in the new version, because it quits the old one.
 */
export async function swap(plan: SwapPlan, steps: SwapSteps = systemSteps): Promise<boolean> {
    const { pid, target, next, data, sessions } = plan;
    const folder = join(data, 'switch');
    // The search of macOS skips folders with this ending, otherwise the app would show up twice.
    const old = join(folder, 'before.noindex', `${APP_NAME}.app`);
    mkdirSync(dirname(old), { recursive: true });
    const say = (text: string) => appendFileSync(join(folder, 'switch.log'), `${new Date().toISOString()} ${text}\n`);
    const giveUp = (reason: string) => (say(`${reason}, nothing changed`), false);

    if (basename(target) !== `${APP_NAME}.app` || basename(next) !== `${APP_NAME}.app`) return giveUp('not this app');
    say('waiting until no session is working');
    if (!plan.isNow && !(await waitForQuiet(pid, sessions, steps))) return giveUp('not quiet after an hour');
    if (!runningIn(target).includes(pid)) return giveUp('a different app than expected');
    try {
        await steps.verify(next);
    } catch (error) {
        return giveUp(`the new version was refused: ${error instanceof Error ? error.message : String(error)}`);
    }
    for (const name of KEPT) if (existsSync(join(data, name))) copyFileSync(join(data, name), join(folder, `${name}.before`));
    const conclude = (isDone: boolean) => writeJson(join(data, OUTCOME), { isDone, ...(plan.release ? { release: plan.release } : {}) });
    const terminals = runningTerminals(data);
    say(`quitting the old app, ${terminals.length} windows continue afterwards`);
    if (!(await stopApp(pid, target, steps))) return giveUp('the app could not be quit');

    rmSync(old, { recursive: true, force: true });
    execFileSync('/bin/cp', ['-R', target, old]);
    try {
        placeApp(next, target);
        conclude(true);
        if (await startApp(plan, terminals, steps)) {
            say('done, the new app is running');
            return true;
        }
        say('the new app does not start');
    } catch (error) {
        say(`error: ${error instanceof Error ? error.message : String(error)}`);
    }
    for (const entry of runningIn(target)) process.kill(entry, 'SIGTERM');
    placeApp(old, target);
    conclude(false);
    for (const name of KEPT) if (existsSync(join(folder, `${name}.before`))) copyFileSync(join(folder, `${name}.before`), join(data, name));
    say((await startApp(plan, terminals, steps)) ? 'old app restored' : `the old app does not start either, it is in ${folder}`);
    return false;
}

export function readPlan(argv: string[]): SwapPlan | undefined {
    const argument = argv.find((entry) => entry.startsWith(SWAP_ARGUMENT));
    if (!argument) return undefined;
    const plan: unknown = JSON.parse(readFileSync(argument.slice(SWAP_ARGUMENT.length), 'utf8'));
    const words = (key: string) => (isFields(plan) && typeof plan[key] === 'string' ? plan[key] : '');
    const pid = isFields(plan) ? Number(plan.pid) : 0;
    if (!Number.isInteger(pid) || pid < 2) throw new Error('The plan for the swap is incomplete.');
    const release = isFields(plan) ? readRelease(plan.release) : undefined;
    return { pid, target: words('target'), next: words('next'), data: words('data'), sessions: words('sessions'), env: words('env'), ...(isFields(plan) && plan.isNow === true ? { isNow: true } : {}), ...(release ? { release } : {}) };
}
