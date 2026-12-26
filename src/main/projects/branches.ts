import type { BranchCount, BranchState, ProjectBranch } from '../../shared/project.ts';
import { run } from '../lib/run.ts';

const FORMAT = '%(refname)%09%(objectname)%09%(upstream)%09%(upstream:track)%09%(committerdate:unix)';
const HEADS = 'refs/heads/';
const RANK: Record<BranchState, number> = { ahead: 0, local: 0, gone: 1, safe: 2 };

export function parseBranches(refs: string, unsaved: Set<string>): ProjectBranch[] {
    const lines = refs.split('\n');
    // If Git knows no branch from the server at all, nothing was ever pushed here. Then nothing was deleted either.
    const wasPushed = lines.some((line) => line.startsWith('refs/remotes/'));
    return lines
        .filter((line) => line.startsWith(HEADS))
        .map((line): ProjectBranch => {
            const [ref = '', , upstream = '', track = '', time = '0'] = line.split('\t');
            const name = ref.slice(HEADS.length);
            const state = track === '[gone]' && wasPushed ? 'gone' : !unsaved.has(name) ? 'safe' : upstream && wasPushed ? 'ahead' : 'local';
            return { name, state, ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0), lastCommitAt: Number(time) * 1000 };
        })
        .sort((a, b) => RANK[a.state] - RANK[b.state] || b.lastCommitAt - a.lastCommitAt);
}

/** `HEAD -> main, feat/x` per line. */
export const parseTips = (output: string) => new Set(output.split(/[\n,]/).map((name) => name.replace('HEAD ->', '').trim()).filter((name) => name && name !== 'HEAD'));

const known = new Map<string, { refs: string; branches: ProjectBranch[] }>();

/** All local branches. Only recalculated when a branch has moved here or on the server. */
export async function readBranches(repo: string): Promise<ProjectBranch[]> {
    const refs = await run('git', ['for-each-ref', 'refs/heads', 'refs/remotes', `--format=${FORMAT}`], { cwd: repo });
    const before = known.get(repo);
    if (before?.refs === refs) return before.branches;
    const tips = await run('git', ['log', '--branches', '--not', '--remotes', '--simplify-by-decoration', '--decorate-refs=refs/heads/', '--format=%D'], { cwd: repo });
    const branches = parseBranches(refs, parseTips(tips));
    known.set(repo, { refs, branches });
    return branches;
}

export async function countBranches(repo: string): Promise<BranchCount> {
    const branches = await readBranches(repo);
    return { total: branches.length, unsaved: branches.filter(({ state }) => state === 'local' || state === 'ahead').length };
}
