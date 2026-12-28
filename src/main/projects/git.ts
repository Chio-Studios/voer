import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { CommitList, DiffFile, DiffOverview, DiffScope, ListedCommit, Project } from '../../shared/types.ts';
import { repoName } from '../github/github.ts';
import { run } from '../lib/run.ts';
import { nameOfRepo } from './layout.ts';
import { readProjectColor } from './project-file.ts';
import { countBranches } from './branches.ts';
import { isTouched, type SessionWork } from '../claude/session-work.ts';
import { joinMoved, markOf, readPicture, readRaw } from './diff-image.ts';
import type { ImageSide } from '../../shared/diff-image.ts';
import { platform } from '../platform/index.ts';
import { t } from '../../texts/index.ts';

const SAFE = ['-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false'];
const DIFF = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAX_NEW_FILE = 400_000;

const git = (repo: string, ...args: string[]) => run('git', [...SAFE, ...args], { cwd: repo });
const lineOf = (repo: string, ...args: string[]) => git(repo, ...args).then((out) => out.trim(), () => '');

const roots = new Map<string, string | undefined>();

/** The repo a folder is in. */
export function repoOf(dir: string): string | undefined {
    const known = roots.get(dir);
    if (known) return known;
    let current = platform.files.native(dir);
    while (!existsSync(join(current, '.git'))) {
        const parent = dirname(current);
        if (parent === current) return undefined;
        current = parent;
    }
    roots.set(dir, current);
    return current;
}

const WORKTREE = /^gitdir: (.+)\/\.git\/worktrees\/[^/]+\s*$/;

/** The main project of a worktree; there `.git` is a file pointing to it. */
export function worktreeOf(path: string): string | undefined {
    const file = join(path, '.git');
    if (!existsSync(file) || !statSync(file).isFile()) return undefined;
    const main = WORKTREE.exec(readFileSync(file, 'utf8'))?.[1];
    return main && platform.files.native(main);
}

export function projectName(path: string): { name: string; group: string } {
    const main = worktreeOf(path);
    if (main && main !== path) {
        const { name, group } = projectName(main);
        return { name: `${name} › ${basename(path)}`, group };
    }
    return nameOfRepo(path);
}

export function parseStatus(status: string): Pick<Project, 'branch' | 'changed' | 'ahead' | 'behind'> {
    const lines = status.split('\n').filter(Boolean);
    const branch = lines.find((line) => line.startsWith('# branch.head '))?.slice(14) ?? '';
    const [, ahead = '0', behind = '0'] = /# branch\.ab \+(\d+) -(\d+)/.exec(status) ?? [];
    return { branch, changed: lines.filter((line) => !line.startsWith('#')).length, ahead: Number(ahead), behind: Number(behind) };
}

const remotes = new Map<string, string>();

async function githubOf(path: string): Promise<string> {
    const known = remotes.get(path);
    if (known) return known;
    const name = repoName(await lineOf(path, 'remote', 'get-url', 'origin'));
    remotes.set(path, name);
    return name;
}

const DAYS = 28;

/** Counts per calendar day, not per 24 hours, otherwise a commit from the evening slips into the wrong day. */
export function countDays(times: number[], now = Date.now()): number[] {
    const today = new Date(now).setHours(0, 0, 0, 0);
    const days = Array.from({ length: DAYS }, () => 0);
    for (const time of times) {
        const place = DAYS - 1 - Math.round((today - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000);
        if (place >= 0 && place < DAYS) days[place] = (days[place] ?? 0) + 1;
    }
    return days;
}

interface History {
    head: string;
    day: string;
    last: string;
    recent: number[];
}
const histories = new Map<string, History>();

/** The latest commits only change together with the commit the branch is at. */
async function historyOf(path: string, head: string): Promise<History> {
    const day = new Date().toDateString();
    const known = histories.get(path);
    if (known?.head === head && known.day === day) return known;
    const [last, recent] = await Promise.all([lineOf(path, 'log', '-1', '--format=%ct %s'), git(path, 'log', `--since=${DAYS}.days`, '--no-merges', '--format=%ct').catch(() => undefined)]);
    const history = { head, day, last, recent: (recent ?? '').split('\n').filter(Boolean).map((line) => Number(line) * 1000) };
    // Without an answer the next round asks again.
    if (/^[0-9a-f]{40,64}$/.test(head) && last && recent !== undefined) histories.set(path, history);
    return history;
}

export async function readProject(path: string): Promise<Project> {
    const [github, status] = await Promise.all([githubOf(path), git(path, 'status', '--porcelain=v2', '--branch')]);
    const { last, recent } = await historyOf(path, /^# branch\.oid (.+)$/m.exec(status)?.[1] ?? '');
    const [, time = '0', subject = ''] = /^(\d+) (.*)$/.exec(last) ?? [];
    const main = worktreeOf(path);
    const branches = main ? undefined : await countBranches(path).catch(() => undefined);
    const color = readProjectColor(main ?? path);
    return { path, ...(main ? { worktreeOf: main } : {}), ...(color ? { color } : {}), ...(branches ? { branches } : {}), ...projectName(path), github, ...parseStatus(status), lastCommit: subject, lastCommitAt: Number(time) * 1000, commitDays: countDays(recent) };
}

interface Compared {
    title: string;
    from: string;
    to?: string;
}

/** Up to where the server already has this branch. Empty if there is nothing to compare with. */
async function pushedBase(repo: string): Promise<string> {
    const upstream = (await lineOf(repo, 'rev-parse', '--verify', '--quiet', '@{upstream}')) || (await lineOf(repo, 'rev-parse', '--verify', '--quiet', 'origin/HEAD'));
    return upstream && lineOf(repo, 'merge-base', upstream, 'HEAD');
}

async function compared(repo: string, scope: DiffScope, work?: SessionWork): Promise<Compared | undefined> {
    const head = await lineOf(repo, 'rev-parse', '--verify', '--quiet', 'HEAD');
    if (scope === 'working') return { title: t.git.notCommittedYet, from: head || EMPTY_TREE };
    if (scope === 'session') {
        if (!work) return undefined;
        const before = head && (await lineOf(repo, 'rev-list', '-1', `--before=${new Date(work.startedAt).toISOString()}`, 'HEAD'));
        return { title: t.git.sinceTheStart, from: before || EMPTY_TREE };
    }
    if (!head) return undefined;
    if (scope === 'commit' || scope.startsWith('commit:')) {
        const commit = scope === 'commit' ? head : scope.slice('commit:'.length);
        if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error(t.git.unknownCommit);
        return { title: await lineOf(repo, 'log', '-1', '--format=%s', commit), from: (await lineOf(repo, 'rev-parse', '--verify', '--quiet', `${commit}^`)) || EMPTY_TREE, to: commit };
    }
    const base = await pushedBase(repo);
    if (!base) return undefined;
    const count = Number(await lineOf(repo, 'rev-list', '--count', `${base}..HEAD`));
    return { title: count === 1 ? t.git.n1CommitNotPushed : t.git.commitsNotPushed(count), from: base, to: head };
}

const STATUS: Record<string, DiffFile['status']> = { A: 'added', D: 'deleted' };

export function parseFiles(names: string, numbers: string): DiffFile[] {
    const status = new Map<string, DiffFile['status']>();
    const fields = names.split('\0');
    for (let index = 0; index + 1 < fields.length; index += 2) status.set(fields[index + 1] ?? '', STATUS[fields[index]?.[0] ?? ''] ?? 'modified');
    return numbers
        .split('\0')
        .filter(Boolean)
        .map((line) => {
            const [added = '0', removed = '0', ...path] = line.split('\t');
            const name = path.join('\t');
            return { path: name, status: status.get(name) ?? 'modified', added: Number(added) || 0, removed: Number(removed) || 0, binary: added === '-' };
        });
}

function newFile(repo: string, path: string): string | undefined {
    const full = inside(repo, path);
    if (!statSync(full).isFile() || statSync(full).size > MAX_NEW_FILE) return undefined;
    const content = readFileSync(full);
    return content.subarray(0, 8000).includes(0) ? undefined : content.toString('utf8');
}

const linesOf = (content: string) => (content === '' ? [] : content.replace(/\n$/, '').split('\n'));

export function inside(repo: string, path: string): string {
    const full = resolve(repo, path);
    if (!full.startsWith(repo.endsWith(sep) ? repo : repo + sep)) throw new Error(t.git.path);
    return full;
}

export async function diffOverview(repo: string, scope: DiffScope, work?: SessionWork): Promise<DiffOverview> {
    const range = await compared(repo, scope, work);
    const isWanted = (path: string) => scope !== 'session' || (work !== undefined && isTouched(work, repo, path));
    if (!range) return { repo, scope, title: t.git.noStateToCompareWith, files: [] };
    const ends = range.to ? [range.from, range.to] : [range.from];
    const [raw, numbers, untracked] = await Promise.all([
        git(repo, 'diff', ...DIFF, '--raw', '--no-abbrev', '-z', ...ends),
        git(repo, 'diff', ...DIFF, '--numstat', '-z', ...ends),
        range.to ? '' : git(repo, 'ls-files', '--others', '--exclude-standard', '-z'),
    ]);
    const { names, contents } = readRaw(raw);
    const added = untracked
        .split('\0')
        .filter((path) => path && !path.endsWith('/') && isWanted(path))
        .slice(0, 400)
        .map((path): DiffFile => {
            const content = newFile(repo, path);
            return { path, status: 'untracked', added: content === undefined ? 0 : linesOf(content).length, removed: 0, binary: content === undefined };
        });
    const found = [...parseFiles(names, numbers).filter((file) => isWanted(file.path)), ...added].map((file) => {
        const mark = markOf(repo, file, contents.get(file.path));
        return mark ? { ...file, mark } : file;
    });
    return { repo, scope, title: range.title, files: (await joinMoved(repo, found, contents)).sort((a, b) => a.path.localeCompare(b.path)) };
}

const MOST_COMMITS = 1000;

export function parseCommits(output: string): ListedCommit[] {
    return output.split('\0').filter(Boolean).map((entry) => {
        const [sha = '', author = '', time = '0', parents = '', ...subject] = entry.split('\x1f');
        return { sha, author, at: Number(time) * 1000, isMerge: parents.trim().includes(' '), subject: subject.join('\x1f') };
    });
}

/** What is not on the server yet, with the same start as the diff `unpushed`. If there is nothing, the latest commits of the branch. */
export async function readCommits(repo: string, amount: number): Promise<CommitList> {
    if (!(await lineOf(repo, 'rev-parse', '--verify', '--quiet', 'HEAD'))) return { kind: 'alone', commits: [], total: 0 };
    const base = await pushedBase(repo);
    const unpushed = base ? Number(await lineOf(repo, 'rev-list', '--count', `${base}..HEAD`)) : 0;
    const range = unpushed > 0 ? `${base}..HEAD` : 'HEAD';
    const limit = Math.max(1, Math.min(MOST_COMMITS, Math.trunc(amount) || 1));
    const [output, all] = await Promise.all([git(repo, 'log', '-z', `-${limit}`, '--format=%H%x1f%an%x1f%ct%x1f%P%x1f%s', range), unpushed || lineOf(repo, 'rev-list', '--count', 'HEAD').then(Number)]);
    return { kind: unpushed > 0 ? 'unpushed' : base ? 'pushed' : 'alone', commits: parseCommits(output), total: Math.min(all, MOST_COMMITS) };
}

/** One side of a picture in the diff. `undefined` if there is none, for example before it was added. */
export async function diffPicture(repo: string, scope: DiffScope, path: string, side: ImageSide, work?: SessionWork): ReturnType<typeof readPicture> {
    inside(repo, path);
    const range = await compared(repo, scope, work);
    return range && readPicture(repo, range, path, side);
}

export async function filePatch(repo: string, scope: DiffScope, path: string, work?: SessionWork): Promise<string> {
    inside(repo, path);
    const range = await compared(repo, scope, work);
    if (!range) return '';
    const ends = range.to ? [range.from, range.to] : [range.from];
    const patch = await git(repo, 'diff', ...DIFF, '-U4', ...ends, '--', path);
    if (patch || range.to || !existsSync(inside(repo, path))) return patch;
    const lines = linesOf(newFile(repo, path) ?? '');
    return lines.length ? [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join('\n') : '';
}
