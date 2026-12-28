import { join } from 'node:path';
import { isFields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { QUIT_NOW, RUNNING_FILE } from '../platform/windows/release.ts';

/** Asks as if someone closed the window, for the setup. `QUIT_NOW` does not ask any more, the swap has waited before. */
export const QUIT = '--quit';
const PATIENCE = 180_000;
const LOOK_EVERY = 250;

export const quitWish = (argv: string[]): typeof QUIT | typeof QUIT_NOW | undefined => ([QUIT, QUIT_NOW] as const).find((wish) => argv.includes(wish));

/** Who is running with this data folder, for whoever waits for its end. */
export const noteRunning = (data: string) => writeJson(join(data, RUNNING_FILE), { pid: process.pid, at: Date.now() });

/** The person wants to keep the app open. */
export function noteStaying(data: string): void {
    const path = join(data, RUNNING_FILE);
    const saved = readJson(path);
    if (isFields(saved)) writeJson(path, { ...saved, staysAt: Date.now() });
}

function isAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** Waits until the running app has really ended. `false` if it stays, for example because the person wants to keep a session. */
export async function waitForEnd(data: string, sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))): Promise<boolean> {
    const since = Date.now();
    const read = () => readJson(join(data, RUNNING_FILE));
    const saved = read();
    const pid = isFields(saved) && Number.isInteger(saved.pid) ? Number(saved.pid) : 0;
    if (pid < 2) return false;
    for (let waited = 0; waited < PATIENCE; waited += LOOK_EVERY) {
        if (!isAlive(pid)) return true;
        const now = read();
        if (isFields(now) && typeof now.staysAt === 'number' && now.staysAt >= since) return false;
        await sleep(LOOK_EVERY);
    }
    return false;
}
