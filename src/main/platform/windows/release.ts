import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';
import { APP_NAME } from '../../../shared/product.ts';
import { isFields } from '../../lib/fields.ts';
import { readJson } from '../../lib/json-file.ts';
import { run } from '../../lib/run.ts';
import { SpokenError, t } from '../../../texts/index.ts';
import type { ReleaseFiles, SwapMachine } from '../platform.ts';
import { ask, systemFolder } from './helper.ts';
import { readList } from './processes.ts';

const PROGRAM = `${APP_NAME}.exe`;
/** From `scripts/setup.iss`, Inno Setup adds the ending. */
const UNINSTALL = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{6E0C7E0B-52C5-4E0B-9C1E-6B8B1B0A9D37}_is1';
/** A virus scanner looks at new files for a moment and holds them. */
const TRIES = 20;
const TRY_AGAIN = 500;

export const releaseFiles: ReleaseFiles = {
    fileOf: (version, arch) => `${APP_NAME}-${version}-windows-${arch}.zip`,
    folder: APP_NAME,
    // Windows knows no signature of ours, so the file has one beside it.
    isSealed: true,
    unpack: async (archive, place) => void (await run(win32.join(systemFolder(), 'tar.exe'), ['-xf', archive, '-C', place], { timeout: 300_000 })),
    /** The seal has already been checked over the whole archive. This only makes sure that it holds the version it claims to be. */
    check: async (app, version) => {
        const saved = readJson(join(app, 'resources/app/package.json'));
        if (!existsSync(join(app, PROGRAM)) || !isFields(saved) || saved.version !== version) throw new SpokenError(() => t.app.downloadIsNotGenuine);
    },
};

/** Tries again while someone still holds a file. `act` must either happen completely or not at all. */
async function patiently(act: () => void, sleep = (ms: number) => new Promise((done) => setTimeout(done, ms)), tries = TRIES): Promise<void> {
    for (let round = 1; ; round++) {
        try {
            return act();
        } catch (error) {
            if (round >= tries) throw error;
            await sleep(TRY_AGAIN);
        }
    }
}

/**
 * On Windows a folder with an open file cannot be deleted, and half of it would be gone by then. Renaming either works or changes
 * nothing. The names beside it are ones nobody else uses, because they are deleted. So the old app steps aside first and comes back if the new one cannot take its place.
 */
export async function placeBeside(from: string, target: string, tries = TRIES): Promise<void> {
    const [beside, aside] = [`${target}.voer-update-new`, `${target}.voer-update-old`];
    for (const path of [beside, aside]) rmSync(path, { recursive: true, force: true });
    cpSync(from, beside, { recursive: true });
    if (existsSync(target)) await patiently(() => renameSync(target, aside), undefined, tries);
    try {
        await patiently(() => renameSync(beside, target), undefined, tries);
    } catch (error) {
        if (existsSync(aside)) renameSync(aside, target);
        throw error;
    }
    try {
        rmSync(aside, { recursive: true, force: true });
    } catch {
        // Cleared away before the next swap.
    }
}

const same = (one: string, two: string) => one.toLowerCase() === two.toLowerCase();
const environment = (env: string): NodeJS.ProcessEnv => {
    const { VOER_DATA: _data, ...own } = process.env;
    return { ...own, ...(env ? { VOER_DATA: env } : {}) };
};
const startOf = (bundle: string, args: string[], env: string) => {
    const child = spawn(join(bundle, PROGRAM), args, { detached: true, stdio: 'ignore', cwd: dirname(bundle), env: environment(env) });
    // Whoever waits for it notices that it is not running.
    child.on('error', () => undefined);
    child.unref();
};

/** A second start with this asks the running app to quit, see `app/quit-request.ts`. Windows has no signal for that. */
export const QUIT_NOW = '--quit-now';
/** Written by the app as soon as its window is there. */
export const RUNNING_FILE = 'running.json';

export const machine: SwapMachine = {
    backup: `before/${APP_NAME}`,
    isApp: (path) => existsSync(join(path, PROGRAM)),
    list: async () => {
        const answer = await ask('processes');
        const parents = readList(answer);
        return answer.filter(isFields).map((entry) => ({ pid: Number(entry.pid), parent: parents.get(Number(entry.pid))?.ppid ?? 0, program: String(entry.path ?? '') }));
    },
    isFrom: (program, bundle) => same(program, win32.join(bundle, PROGRAM)),
    quit: (_pid, bundle, env) => startOf(bundle, [QUIT_NOW], env),
    keep: (from, to) => cpSync(from, to, { recursive: true }),
    place: (from, target) => placeBeside(from, target),
    start: (bundle, env) => startOf(bundle, [], env),
    /** A broken app shows an error window here and would count as running. A virus scanner makes the first start slow. */
    isUp: (data, since) => {
        const saved = readJson(join(data, RUNNING_FILE));
        return isFields(saved) && typeof saved.at === 'number' && saved.at >= since;
    },
    /** The list of installed programs should name the new version. A copy without the setup is not in it. */
    finish: (target, version) => {
        if (!existsSync(join(dirname(target), 'unins000.exe'))) return;
        try {
            // Waited for, because this process ends right after and would take the other one along.
            execFileSync(win32.join(systemFolder(), 'reg.exe'), ['add', UNINSTALL, '/v', 'DisplayVersion', '/d', version, '/f'], { windowsHide: true, stdio: 'ignore', timeout: 10_000 });
        } catch {
            // Only the number in the list is old then.
        }
    },
};
