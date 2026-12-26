import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PushBranch, PushProject, PushResult, PushRule, PushWish } from '../../shared/push.ts';
import { ruleOf } from '../../shared/push.ts';
import type { Project } from '../../shared/types.ts';
import { repoName } from '../github/github.ts';
import { isFields } from '../lib/fields.ts';
import { mapLimited, run } from '../lib/run.ts';
import { readBranches } from './branches.ts';
import { readLive } from './push-live.ts';
import { SpokenError, t } from '../../texts/index.ts';

const MOST_COMMITS = 60;
/** A project may run its own checks before the push. */
const PUSH_TAKES = 10 * 60_000;

interface PushContext {
    rules: Record<string, PushRule>;
    /** Repos with write access, empty as long as GitHub has not answered yet. */
    writable: string[];
}

const git = (repo: string, ...args: string[]) => run('git', args, { cwd: repo });
const lineOf = (repo: string, ...args: string[]) => git(repo, ...args).then((out) => out.trim(), () => '');

async function describe(repo: string, github: string, name: string, lastCommitAt: number, rules: PushContext['rules']): Promise<PushBranch | undefined> {
    const head = await lineOf(repo, 'rev-parse', '--verify', `refs/heads/${name}^{commit}`);
    if (!head) return undefined;
    // A branch from `origin/main` often tracks `main`. Pushes always go to the branch's own name, only that counts.
    const remote = await lineOf(repo, 'rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`);
    const [commits, behind, live] = await Promise.all([lineOf(repo, 'rev-list', '--count', head, '--not', '--remotes'), remote ? lineOf(repo, 'rev-list', '--count', `${head}..${remote}`) : '0', readLive(repo, head, name, ruleOf(rules, github, name))]);
    return Number(commits) > 0 ? { name, head, commits: Number(commits), lastCommitAt, isNew: remote === '', behind: Number(behind), ...live } : undefined;
}

/** Asks Git for the place, it can also be set with `core.hooksPath`. Git only runs the file if it is executable. */
async function runsOwnCheck(repo: string): Promise<boolean> {
    const place = await run('git', ['rev-parse', '--git-path', 'hooks/pre-push'], { cwd: repo, use: 'push' }).then((out) => out.trim(), () => '');
    return place !== '' && access(resolve(repo, place), constants.X_OK).then(() => true, () => false);
}

export async function readPushProject({ path, name, github, changed }: Project, { rules, writable }: PushContext): Promise<PushProject | undefined> {
    const unsaved = (await readBranches(path)).filter(({ state }) => state === 'local' || state === 'ahead');
    if (unsaved.length === 0) return undefined;
    // `pushurl` can point somewhere other than what the app shows as the repo.
    const target = repoName(await lineOf(path, 'remote', 'get-url', '--push', 'origin'));
    const branches = await mapLimited(unsaved, 4, (branch) => describe(path, github, branch.name, branch.lastCommitAt, rules));
    const known = branches.flatMap((branch) => branch ?? []);
    const blocked = !github || target.toLowerCase() !== github.toLowerCase() ? 'remote' : rules[github] === 'never' ? 'rule' : '';
    const isForeign = writable.length > 0 && !writable.some((repo) => repo.toLowerCase() === github.toLowerCase());
    const commits = Number(await lineOf(path, 'rev-list', '--count', ...known.map((branch) => branch.head), '--not', '--remotes'));
    return known.length > 0 ? { path, commits, name, repo: github, changed, branches: known, blocked, isForeign, hasOwnCheck: await runsOwnCheck(path) } : undefined;
}

export async function readPushPlan(projects: Project[], context: PushContext): Promise<PushProject[]> {
    const found = await mapLimited(projects.filter((project) => !project.worktreeOf), 6, (project) => readPushProject(project, context));
    return found.flatMap((project) => project ?? []);
}

export async function readPushCommits(repo: string, branch: string): Promise<{ subject: string; at: number }[]> {
    const output = await git(repo, 'log', `-${MOST_COMMITS}`, '--format=%ct%x09%s', `refs/heads/${branch}`, '--not', '--remotes', '--');
    return output.split('\n').filter(Boolean).map((line) => {
        const [time = '0', ...subject] = line.split('\t');
        return { at: Number(time) * 1000, subject: subject.join('\t') };
    });
}

/** From Git's answer, why it did not work. */
export function whyRejected(output: string, isTimeout = false): string {
    if (isTimeout) return t.git.tookTooLongFirstCheck;
    if (/GH013|rule violations|push protection/i.test(output)) return t.git.githubRejectsThePushBecause;
    if (/GH006|protected branch/i.test(output)) return t.git.theBranchIsProtected;
    if (/non-fast-forward|fetch first|\[rejected\]/i.test(output)) return t.git.thereIsSomethingNewer;
    if (/GH007|private email/i.test(output)) return t.git.githubRejectsItBecause;
    if (/could not resolve host|timed out|network is (down|unreachable)|failed to connect/i.test(output)) return t.git.githubIsUnreachable;
    if (/permission denied|authentication failed|could not read (username|password)|HTTP 40[13]|error: 403|repository not found/i.test(output)) return t.git.noAccessToTheRepo;
    const said = output.split('\n').map((line) => line.trim()).filter((line) => line && !/^(To |hint:|error: failed to push)/.test(line));
    return t.git.gitSays(said.slice(-2).join(' ').slice(0, 240) || t.git.nothingMorePrecise);
}

/** Uploads exactly the commits shown: never by force, without tags and always under the name of the branch. */
export async function pushBranches(project: Project, wishes: PushWish[], context: PushContext): Promise<PushResult[]> {
    const plan = await readPushProject(project, context);
    if (plan?.blocked === 'rule') throw new Error(t.git.isLockedForPushing(project.github));
    if (plan?.blocked === 'remote') throw new Error(t.git.thisProject);
    const results: PushResult[] = [];
    for (const { branch, head, isLiveAccepted } of wishes) results.push({ branch, error: await pushOne(project.path, plan?.branches.find((entry) => entry.name === branch), head, isLiveAccepted) });
    return results;
}

async function pushOne(repo: string, branch: PushBranch | undefined, head: string, isLiveAccepted: boolean): Promise<string> {
    if (!branch || branch.head !== head) return t.git.theBranchHasChanged;
    if (branch.behind > 0) return t.git.thereIsSomethingNewer;
    if (branch.live !== 'no' && !isLiveAccepted) return t.git.thePushCouldGoLive;
    try {
        await run('git', ['push', '--porcelain', '--no-follow-tags', '--recurse-submodules=no', 'origin', `${branch.head}:refs/heads/${branch.name}`], { cwd: repo, timeout: PUSH_TAKES, use: 'push', env: { GIT_TERMINAL_PROMPT: '0' } });
        return '';
    } catch (error) {
        if (error instanceof SpokenError) return error.message;
        return whyRejected(isFields(error) ? `${error.stderr ?? ''}\n${error.stdout ?? ''}` : String(error), isFields(error) && error.killed === true);
    }
}
