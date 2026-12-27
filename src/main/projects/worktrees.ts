import { appendFileSync, copyFileSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { GitHubTask } from '../../shared/github.ts';
import { projectName, repoOf, worktreeOf } from './git.ts';
import { WORKTREES, worktreesBeside } from './layout.ts';
import { worktreesOf } from './projects.ts';
import { platform } from '../platform/index.ts';
import { run } from '../lib/run.ts';
import { SpokenError, t } from '../../texts/index.ts';

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
const TIMEOUT = 120_000;
const LARGEST_COPY = 5 * 1024 * 1024;
const MOST_COPIES = 500;
const REBUILT = /(^|\/)(node_modules|dist|build|target|coverage|\.next|\.turbo|\.git|\.expo|Pods|DerivedData)\/$/;

const plain = (title: string) => title.toLowerCase().replace(/[äöüß]/g, (letter) => UMLAUTS[letter] ?? '').replace(/[^a-z0-9]+/g, '-');

/** Short name for folder and branch from a title. */
export function slug(title: string): string {
    return plain(title).slice(0, 40).replace(/^-+|-+$/g, '') || 'task';
}

const mainOf = (repo: string) => worktreeOf(repo) ?? repo;

/** All worktrees of a project are together: next to its main folder in the suggested layout, otherwise in the workspace folder. */
export function worktreeFolder(repo: string, workspace: string): string {
    const main = mainOf(repo);
    const beside = worktreesBeside(main);
    if (beside) return beside;
    const { name, group } = projectName(main);
    const folder = join(workspace, WORKTREES, plain(name));
    return isUsedByOther(folder, main) ? join(workspace, WORKTREES, plain(`${group} ${name}`)) : folder;
}

/** Where a session in the main folder may work as well: the place for new worktrees, and those that are somewhere else. */
export function worktreePlaces(main: string, workspace: string): string[] {
    const folder = worktreeFolder(main, workspace);
    // Only what points back here. The list alone comes from the repo and could name any folder of this Mac.
    const others = worktreesOf(main).filter((path) => !inFolder(path, folder) && !inFolder(path, main) && isSamePlace(worktreeOf(path), main));
    return [folder, ...others];
}

const inFolder = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);
const isSamePlace = (one: string | undefined, two: string) => one !== undefined && existsSync(one) && realpathSync(one) === realpathSync(two);

function isUsedByOther(folder: string, main: string): boolean {
    if (!existsSync(folder)) return false;
    const owners = readdirSync(folder).flatMap((name) => worktreeOf(join(folder, name)) ?? []);
    return owners.length > 0 && !owners.some((owner) => realpathSync(owner) === realpathSync(main));
}

export interface NewWorktree {
    path: string;
    branch: string;
}

const succeeds = (cwd: string, ...args: string[]) => run('git', args, { cwd }).then(() => true, () => false);

interface Listed {
    path: string;
    branch: string;
}

export function parseWorktrees(output: string): Listed[] {
    return output.split('\n\n').flatMap((block) => {
        const path = /^worktree (.+)$/m.exec(block)?.[1];
        return path ? [{ path: platform.files.native(path), branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? '' }] : [];
    });
}

const listed = async (main: string) => parseWorktrees(await run('git', ['worktree', 'list', '--porcelain'], { cwd: main }));

/** If the folder for worktrees is inside another repo, they should not show up there as new files. The entry only applies to this computer. */
async function hideWorktrees(folder: string, workspace: string): Promise<void> {
    const shared = join(workspace, WORKTREES);
    const hidden = inFolder(folder, shared) ? shared : folder;
    const outer = repoOf(dirname(hidden));
    if (!outer || (await succeeds(outer, 'check-ignore', '-q', join(hidden, 'x')))) return;
    const file = (await run('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: outer })).trim();
    const path = isAbsolute(file) ? file : join(outer, file);
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `\n/${relative(outer, hidden).split(sep).join('/').replace(/[\\*?[\]]/g, '\\$&')}/\n`);
}

/** Where a new branch starts from. If the branch is further along on the server than here, the server counts. */
async function startOf(main: string, base: string): Promise<string> {
    if (!base) return (await succeeds(main, 'rev-parse', '--verify', '--quiet', 'origin/HEAD')) ? 'origin/HEAD' : 'HEAD';
    const [here, there] = [`refs/heads/${base}`, `refs/remotes/origin/${base}`];
    const [isHere, isThere] = await Promise.all([here, there].map((ref) => succeeds(main, 'rev-parse', '--verify', '--quiet', ref)));
    if (!isHere && !isThere) throw new SpokenError(() => t.git.theBranchDoesNotExist(base));
    if (!isHere) return there;
    return isThere && (await succeeds(main, 'merge-base', '--is-ancestor', here, there)) ? there : here;
}

/** Creates a worktree or takes the one that already has the branch. Uncommitted work stays untouched. */
export async function createWorktree(repo: string, workspace: string, { name, branch, base = '' }: { name: string; branch: string; base?: string }): Promise<NewWorktree> {
    const main = mainOf(repo);
    const known = (await listed(main)).find((entry) => entry.branch === branch);
    const path = join(worktreeFolder(main, workspace), name);
    // Git names the path without symlinks, but the same folder should not appear under two names.
    if (known && existsSync(known.path)) return { path: existsSync(path) && realpathSync(path) === realpathSync(known.path) ? path : known.path, branch };
    if (existsSync(path)) throw new SpokenError(() => t.git.alreadyExistsButDoes(path, branch));
    const start = await startOf(main, base);
    await hideWorktrees(dirname(path), workspace);
    mkdirSync(dirname(path), { recursive: true });
    const target = (await succeeds(main, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)) ? [path, branch] : ['--no-track', '-b', branch, path, start];
    await run('git', ['worktree', 'add', ...target], { cwd: main, timeout: TIMEOUT, use: 'change' });
    await copyLocalFiles(main, path);
    return { path, branch };
}

export function addWorktree(repo: string, workspace: string, task: GitHubTask, base = ''): Promise<NewWorktree> {
    const name = `${task.number}-${slug(task.title)}`;
    return createWorktree(repo, workspace, { name, branch: `issue/${name}`, base });
}

/** A place of its own without a task, numbered per day. */
export async function addDayWorktree(repo: string, workspace: string, now = new Date()): Promise<NewWorktree> {
    const day = now.toLocaleDateString('sv');
    const taken = new Set((await run('git', ['for-each-ref', '--format=%(refname:short)', `refs/heads/session/${day}-*`], { cwd: mainOf(repo) })).split('\n'));
    let count = 1;
    while (taken.has(`session/${day}-${count}`)) count++;
    return createWorktree(repo, workspace, { name: `${day}-${count}`, branch: `session/${day}-${count}` });
}

const isPlainFile = (path: string) => {
    const info = lstatSync(path, { throwIfNoEntry: false });
    return info !== undefined && info.isFile() && info.size <= LARGEST_COPY;
};

/** Files ignored by Git. Whole folders only appear as folders, otherwise every package would come one by one. */
async function ignoredEntries(repo: string): Promise<string[]> {
    return (await run('git', ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], { cwd: repo })).split('\0').filter(Boolean);
}

/** What a new worktree needs and Git does not bring: according to `.worktreeinclude`, otherwise the `.env` files. */
export async function localFiles(repo: string): Promise<string[]> {
    const entries = await ignoredEntries(repo);
    if (!existsSync(join(repo, '.worktreeinclude'))) return entries.filter((path) => /(^|\/)\.env(\.[^/]+)?$/.test(path)).slice(0, MOST_COPIES);
    const places = entries.filter((path) => !REBUILT.test(path)).map((path) => `:(literal)${path}`);
    if (places.length === 0) return [];
    const wanted = await run('git', ['ls-files', '-z', '--others', '--ignored', '--exclude-from=.worktreeinclude', '--', ...places.slice(0, 4000)], { cwd: repo });
    return wanted.split('\0').filter(Boolean).slice(0, MOST_COPIES);
}

async function copyLocalFiles(from: string, to: string): Promise<void> {
    for (const path of await localFiles(from)) {
        const [source, target] = [join(from, path), join(to, path)];
        if (!isPlainFile(source) || existsSync(target) || !realpathSync(source).startsWith(realpathSync(from) + sep)) continue;
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(source, target, constants.COPYFILE_EXCL);
    }
}

/** Why a worktree can't go yet; empty if everything in it also exists elsewhere. */
export const whyKeep = async (path: string): Promise<string> => (await reasonToKeep(path))?.() ?? '';

async function reasonToKeep(path: string): Promise<(() => string) | undefined> {
    const main = worktreeOf(path);
    if (!main) return () => t.git.notAWorktree;
    if ((await run('git', ['status', '--porcelain'], { cwd: path })).trim()) return () => t.git.thereAreChangesHereWithout;
    const base = (await succeeds(main, 'rev-parse', '--verify', '--quiet', 'origin/HEAD')) ? 'origin/HEAD' : (await run('git', ['rev-parse', 'HEAD'], { cwd: main })).trim();
    const isInside = await succeeds(path, 'merge-base', '--is-ancestor', 'HEAD', base);
    if (!isInside && (await run('git', ['cherry', base, 'HEAD'], { cwd: path })).split('\n').some((line) => line.startsWith('+'))) return () => t.git.theBranch;
    const own = (await ignoredEntries(path)).filter((file) => !file.endsWith('/') && !isSameFile(join(path, file), join(main, file)));
    const kept = own.filter((file) => !/(^|\/)(\.DS_Store|[^/]+\.(log|tsbuildinfo))$/.test(file));
    return kept.length > 0 ? () => t.git.ownFilesThatGitDoes(kept.slice(0, 3).join(', ')) : undefined;
}

function isSameFile(one: string, two: string): boolean {
    return isPlainFile(one) && isPlainFile(two) && readFileSync(one).equals(readFileSync(two));
}

/** Removes a worktree only if nothing in it gets lost. The branch goes too if Git considers it merged. */
export async function removeWorktree(path: string): Promise<void> {
    const main = worktreeOf(path);
    const reason = await reasonToKeep(path);
    if (!main || reason) throw new SpokenError(() => t.git.theWorktreeStays(reason?.() ?? t.git.notAWorktree));
    const branch = (await listed(main)).find((entry) => existsSync(entry.path) && realpathSync(entry.path) === realpathSync(path))?.branch;
    await run('git', ['worktree', 'remove', path], { cwd: main, timeout: TIMEOUT, use: 'change' });
    if (branch) await run('git', ['branch', '-d', branch], { cwd: main, use: 'change' }).catch(() => undefined);
}
