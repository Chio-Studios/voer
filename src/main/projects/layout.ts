import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';

/**
 * The suggested layout: `projects/<group>/<project>/<main branch>/` with `worktrees/<name>/` next to it. The folder is named after
 * the main branch, but that can change and another branch can be checked out, so its name alone decides nothing.
 * Repos anywhere else work just as well.
 */
export const WORKTREES = 'worktrees';
const PROJECTS = 'projects';
/** What the main folder was called before it was named after the branch. */
const BEFORE = 'source';

const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
/** Worktrees and submodules have a file there. */
const isMainRepo = (path: string) => isFolder(join(path, '.git'));

/** The parts below the last `projects` folder, `undefined` outside of one. */
function belowProjects(path: string): string[] | undefined {
    const parts = path.split(sep).filter(Boolean);
    const at = parts.lastIndexOf(PROJECTS);
    return at < 0 ? undefined : parts.slice(at + 1);
}

function reposBeside(path: string): boolean {
    const parent = dirname(path);
    try {
        return readdirSync(parent, { withFileTypes: true }).some((entry) => entry.isDirectory() && entry.name !== basename(path) && isMainRepo(join(parent, entry.name)));
    } catch {
        return false;
    }
}

function isBranch(repo: string, name: string): boolean {
    const refs = [`refs/heads/${name}`, `refs/remotes/origin/${name}`];
    if (refs.some((ref) => existsSync(join(repo, '.git', ref)))) return true;
    const packed = join(repo, '.git/packed-refs');
    return existsSync(packed) && readFileSync(packed, 'utf8').split('\n').some((line) => refs.includes(line.slice(41)));
}

/** Is this folder only the place for the repo, so that the project is called like the folder above it? */
export function isMainFolder(repo: string): boolean {
    if (basename(repo) === BEFORE) return true;
    const place = belowProjects(repo);
    if (place?.includes(BEFORE) || !isMainRepo(repo) || reposBeside(repo)) return false;
    return place?.length === 3 || isFolder(join(dirname(repo), WORKTREES)) || isBranch(repo, basename(repo));
}

/** Name and group of the project a main folder belongs to. */
export function nameOfRepo(repo: string): { name: string; group: string } {
    const place = belowProjects(repo);
    const parts = (place ?? repo.split(sep).filter(Boolean)).filter((part) => part !== BEFORE);
    if (parts.length > 1 && basename(repo) !== BEFORE && isMainFolder(repo)) parts.pop();
    const [first, ...rest] = place ? parts : [];
    if (!first) return { name: parts.at(-1) ?? basename(repo), group: '' };
    // Without a group folder the project is directly below `projects`.
    return rest.length > 0 ? { name: rest.join(' '), group: first } : { name: first, group: '' };
}

/** Where the worktrees of a repo in the suggested layout go; `undefined` if it is somewhere else. */
export function worktreesBeside(repo: string): string | undefined {
    const place = belowProjects(repo);
    if (place?.includes(BEFORE) || basename(repo) === BEFORE) return undefined;
    const beside = join(dirname(repo), WORKTREES);
    if (isMainFolder(repo)) return beside;
    // Several repos in one project would otherwise argue about the names.
    return place?.length === 3 && isMainRepo(repo) ? join(beside, basename(repo)) : undefined;
}
