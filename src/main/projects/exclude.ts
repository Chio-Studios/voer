import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { run } from '../lib/run.ts';

const isIgnored = (repo: string, path: string) => run('git', ['check-ignore', '-q', path], { cwd: repo }).then(() => true, () => false);

/** Keeps something out of Git on this computer only, the project itself stays as it is. `path` starts at the repo. Says whether Git ignores it now. */
export async function excludeHere(repo: string, path: string, isFolder = false): Promise<boolean> {
    const probe = join(repo, path, isFolder ? 'x' : '');
    if (await isIgnored(repo, probe)) return true;
    const place = (await run('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: repo })).trim();
    const file = isAbsolute(place) ? place : join(repo, place);
    const line = `/${path.replace(/[\\*?[\]]/g, '\\$&')}${isFolder ? '/' : ''}`;
    // The project may insist on having it, then the line is there and does not help.
    if (existsSync(file) && readFileSync(file, 'utf8').split(/\r?\n/).includes(line)) return false;
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `\n${line}\n`);
    return isIgnored(repo, probe);
}
