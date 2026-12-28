import { execFile } from 'node:child_process';
import { gitEnvironment, type GitUse } from './git-guard.ts';

interface RunOptions {
    cwd?: string;
    timeout?: number;
    /** Exit codes that are not an error. */
    accept?: number[];
    env?: Record<string, string>;
    /** Only for Git: what for. Without it Git may only read. */
    use?: GitUse;
}

export const run = (command: string, args: string[], options: RunOptions = {}): Promise<string> => runRaw(command, args, options).then((output) => output.toString('utf8'));

/** For everything that is not text. */
export function runRaw(command: string, args: string[], { cwd, timeout = 15_000, accept = [], env, use }: RunOptions = {}): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        execFile(command, args, { encoding: 'buffer', windowsHide: true, cwd, timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C.UTF-8', ...(command === 'git' ? gitEnvironment(cwd, use) : {}), ...env } }, (error, stdout, stderr) => {
            if (error && !accept.includes(Number(error.code))) reject(Object.assign(error, { stdout: stdout.toString('utf8'), stderr: stderr.toString('utf8') }));
            else resolve(stdout);
        });
    });
}

/** Works through a list with at most `limit` tasks at once; errors leave the entry out. */
export async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = [];
    const queue = [...items.entries()];
    await Promise.all(
        Array.from({ length: limit }, async () => {
            for (let next = queue.shift(); next; next = queue.shift()) {
                const [index, item] = next;
                try {
                    results[index] = await work(item);
                } catch {
                    continue;
                }
            }
        }),
    );
    return results.filter((result) => result !== undefined);
}
