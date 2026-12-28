import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { platform } from '../platform/index.ts';
import type { SwapMachine } from '../platform/platform.ts';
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
/** The new version does the swap. This is its first sign of life. */
export const BEGUN = 'switch/begun';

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
const SLOWEST_START = 120_000;
const LOOK_UP = 1000;
const LIST_TRIES = 4;
const KEPT = ['settings.json', 'terminals.json'];
/** Longer than the old app gives its processes to clean up (`leftovers.ts`), with room for slow answers of macOS. */
const QUIT_ROUNDS = 180;
export const SWAP_ARGUMENT = '--swap=';

export const systemSteps: SwapSteps = {
    start: (bundle, env) => platform.app.machine.start(bundle, env),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    verify: () => undefined,
};

/** The app itself, on Windows also its helpers. */
const runningIn = async (bundle: string, { list, isFrom }: SwapMachine) => (await list()).filter(({ program }) => isFrom(program, bundle)).map((entry) => entry.pid);

/** Is a Claude session working that this app has started? */
export async function isWorking(pid: number, sessions: string, { list }: SwapMachine): Promise<boolean> {
    const parents = new Map((await list()).map((entry) => [entry.pid, entry.parent]));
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

export async function waitForQuiet(pid: number, sessions: string, { sleep }: SwapSteps, machine: SwapMachine): Promise<boolean> {
    const end = Date.now() + PATIENCE;
    for (let quiet = 0; quiet < QUIET_ROUNDS; ) {
        if (Date.now() > end) return false;
        quiet = (await isWorking(pid, sessions, machine)) ? 0 : quiet + 1;
        await sleep(LOOK_EVERY);
    }
    return true;
}

export async function stopApp(pid: number, bundle: string, { sleep }: SwapSteps, env = '', machine = platform.app.machine): Promise<boolean> {
    machine.quit(pid, bundle, env);
    for (let round = 0; round < QUIT_ROUNDS; round++) {
        if (!(await runningIn(bundle, machine)).includes(pid)) return true;
        await sleep(500);
    }
    return false;
}

/** Starts it and lets the windows that were running before carry on. Does it stay up? */
export async function startApp(plan: Pick<SwapPlan, 'target' | 'data' | 'env'>, terminals: string[], { start, sleep }: SwapSteps, machine: SwapMachine): Promise<boolean> {
    // Written only now, because the app accepts the list for just a few minutes.
    writeFileSync(join(plan.data, RESUME_FILE), JSON.stringify({ at: Date.now(), terminals }));
    const since = Date.now();
    start(plan.target, plan.env);
    if (machine.isUp) {
        for (let waited = 0; !machine.isUp(plan.data, since); waited += LOOK_UP) {
            if (waited >= SLOWEST_START) return false;
            await sleep(LOOK_UP);
        }
    }
    await sleep(STAYS_UP);
    return (await runningIn(plan.target, machine)).length > 0;
}

/**
 * Swaps the installed app for a new version: waits until none of its sessions is working, sets the old one aside,
 * starts the new one and brings the old one back if that fails. Runs in the new version, because it quits the old one.
 */
export async function swap(plan: SwapPlan, steps: SwapSteps = systemSteps, given: SwapMachine = platform.app.machine): Promise<boolean> {
    const machine = patient(given, steps);
    const { pid, target, next, data, sessions } = plan;
    const folder = join(data, 'switch');
    const old = join(folder, machine.backup);
    mkdirSync(dirname(old), { recursive: true });
    const say = (text: string) => attempt(() => appendFileSync(join(folder, 'switch.log'), `${new Date().toISOString()} ${text}\n`));
    writeFileSync(join(data, BEGUN), '');
    const giveUp = (reason: string) => (say(`${reason}, nothing changed`), false);

    if (!machine.isApp(target) || !machine.isApp(next)) return giveUp('not this app');
    say('waiting until no session is working');
    if (!plan.isNow && !(await waitForQuiet(pid, sessions, steps, machine))) return giveUp('not quiet after an hour');
    if (!(await runningIn(target, machine)).includes(pid)) return giveUp('a different app than expected');
    try {
        await steps.verify(next);
    } catch (error) {
        return giveUp(`the new version was refused: ${wordsOf(error)}`);
    }
    // While the old app still runs: if the disk is full, nothing has happened yet.
    try {
        rmSync(old, { recursive: true, force: true });
        machine.keep(target, old);
        for (const name of KEPT) if (existsSync(join(data, name))) copyFileSync(join(data, name), join(folder, `${name}.before`));
    } catch (error) {
        return giveUp(`the old app could not be kept: ${wordsOf(error)}`);
    }
    const conclude = (isDone: boolean) => writeJson(join(data, OUTCOME), { isDone, ...(plan.release ? { release: plan.release } : {}) });
    const terminals = runningTerminals(data);

    // From here on the old app may be gone. Whatever goes wrong, one of the two has to run in the end.
    let isReplaced = false;
    try {
        say(`quitting the old app, ${terminals.length} windows continue afterwards`);
        if (!(await stopApp(pid, target, steps, plan.env, machine))) return giveUp('the app could not be quit');
        isReplaced = true;
        await machine.place(next, target);
        conclude(true);
        if (await startApp(plan, terminals, steps, machine)) {
            if (plan.release) machine.finish(target, plan.release.version);
            say('done, the new app is running');
            return true;
        }
        say('the new app does not start');
    } catch (error) {
        say(`error: ${wordsOf(error)}`);
    }
    if (isReplaced) await restore();
    attempt(() => conclude(false));
    const isBack = await startApp(plan, terminals, steps, machine).catch((error: unknown) => (say(`error: ${wordsOf(error)}`), false));
    say(isBack ? 'old app restored' : `the old app does not start either, it is in ${folder}`);
    return false;

    async function restore(): Promise<void> {
        for (const entry of await runningIn(target, machine).catch(() => [])) attempt(() => process.kill(entry, 'SIGTERM'));
        try {
            await machine.place(old, target);
        } catch (error) {
            // Then the old app is still in its place, or in the folder of the swap.
            say(`error while restoring: ${wordsOf(error)}`);
        }
        for (const name of KEPT) attempt(() => existsSync(join(folder, `${name}.before`)) && copyFileSync(join(folder, `${name}.before`), join(data, name)));
    }
}

const wordsOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** For everything that must not stop the way back. */
function attempt(act: () => unknown): void {
    try {
        act();
    } catch {
        return;
    }
}

/** One missed answer about the running programs must not end a swap halfway. */
function patient(machine: SwapMachine, { sleep }: SwapSteps): SwapMachine {
    const list = async () => {
        for (let round = 1; ; round++) {
            try {
                return await machine.list();
            } catch (error) {
                if (round >= LIST_TRIES) throw error;
                await sleep(1000);
            }
        }
    };
    return { ...machine, list };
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
