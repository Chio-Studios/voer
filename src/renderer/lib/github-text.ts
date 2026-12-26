import type { GitHubPull } from '../../shared/github.ts';
import type { Project } from '../../shared/types.ts';
import { count } from './format.ts';
import { t } from '../../texts/index.ts';

const CHECKS: Record<GitHubPull['checks'], string> = { get ok() { return t.lib.checksGreen; }, get failed() { return t.lib.checksRed; }, get running() { return t.lib.checksRunning; }, get none() { return t.lib.noChecks; } };

export const checksText = (checks: GitHubPull['checks']) => CHECKS[checks];
export const shortRepo = (repo: string) => repo.split('/')[1] ?? repo;

export function pullNote(pull: GitHubPull): string {
    return [shortRepo(pull.repo), pull.isDraft ? t.lib.draft : '', CHECKS[pull.checks], pull.openThreads > 0 ? count(pull.openThreads, t.lib.commentOpen, t.lib.commentsOpen) : ''].filter(Boolean).join(', ');
}

/** The person's own folder for a GitHub repo, the main project first. */
export function projectOf(projects: Project[], repo: string): Project | undefined {
    const own = projects.filter((project) => project.github === repo);
    return own.find((project) => !project.worktreeOf) ?? own[0];
}
