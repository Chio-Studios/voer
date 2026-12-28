import { appendFileSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { run } from '../lib/run.ts';

const isIgnored = (repo: string, path: string) => run('git', ['check-ignore', '-q', path], { cwd: repo }).then(() => true, () => false);

const LARGEST = 1024 * 1024;

/** The folder can come from somebody else: only a real file is written to, never what a link leads to. `false`: nothing was added. */
function addLine(file: string, line: string): boolean {
    const found = lstatSync(file, { throwIfNoEntry: false });
    if (found && !found.isFile()) return false;
    // It could have become a link in the meantime. Windows does not know these two.
    const handle = openSync(file, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 0o644);
    try {
        const now = fstatSync(handle);
        if (!now.isFile() || now.size > LARGEST) return false;
        // The project may insist on having it, then the line is there and does not help.
        if (readFileSync(handle, 'utf8').split(/\r?\n/).includes(line)) return false;
        appendFileSync(handle, `\n${line}\n`);
        return true;
    } finally {
        closeSync(handle);
    }
}

/** Keeps something out of Git on this computer only, the project itself stays as it is. `path` starts at the repo. Says whether Git ignores it now. */
export async function excludeHere(repo: string, path: string, isFolder = false): Promise<boolean> {
    const probe = join(repo, path, isFolder ? 'x' : '');
    if (await isIgnored(repo, probe)) return true;
    const place = (await run('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: repo })).trim();
    const file = isAbsolute(place) ? place : join(repo, place);
    const line = `/${path.replace(/[\\*?[\]]/g, '\\$&')}${isFolder ? '/' : ''}`;
    mkdirSync(dirname(file), { recursive: true });
    return addLine(file, line) && isIgnored(repo, probe);
}
