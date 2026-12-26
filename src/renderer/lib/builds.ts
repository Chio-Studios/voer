import type { GitHubBuild } from '../../shared/github.ts';
import { t } from '../../texts/index.ts';

const WEEK = 7 * 86_400_000;

export const BUILD_TEXT: Record<GitHubBuild['state'], string> = { get running() { return t.lib.running; }, get ok() { return t.lib.green; }, get failed() { return t.lib.red; }, get cancelled() { return t.lib.cancelled; } };
export const BUILD_COLORS: Record<GitHubBuild['state'], string> = { running: 'var(--accent)', ok: 'var(--green)', failed: 'var(--alert)', cancelled: 'var(--fg3)' };

/** The latest run per workflow and branch, only that matters. */
export function latestBuilds(builds: GitHubBuild[]): GitHubBuild[] {
    const newest = new Map<string, GitHubBuild>();
    for (const build of [...builds].sort((a, b) => b.startedAt - a.startedAt)) {
        const key = `${build.repo} ${build.name} ${build.branch}`;
        if (!newest.has(key)) newest.set(key, build);
    }
    return [...newest.values()];
}

/** How a repo is doing: is something running, is something red, otherwise green. Runs older than a week don't count. */
export function buildState(builds: GitHubBuild[], repo: string, now = Date.now()): 'running' | 'failed' | 'ok' | undefined {
    const own = latestBuilds(builds.filter((build) => build.repo === repo && now - build.updatedAt < WEEK));
    if (own.length === 0) return undefined;
    if (own.some((build) => build.state === 'running')) return 'running';
    if (own.some((build) => build.state === 'failed')) return 'failed';
    return own.some((build) => build.state === 'ok') ? 'ok' : undefined;
}

export const fixText = ({ repo, id, name }: GitHubBuild) => t.lib.theActionsRun(name, repo, id, repo);
