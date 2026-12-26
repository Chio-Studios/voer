import type { GitHubPull, GitHubTask } from '../../shared/github.ts';
import type { Snapshot } from '../../shared/types.ts';
import { attempt, showView } from './actions.ts';
import { api } from './api.ts';
import { projectOf } from './github-text.ts';
import { getState, notice, type MenuItem } from './store.ts';
import { t } from '../../texts/index.ts';

/** The open PR for the branch a project is currently on. */
export function pullOf({ projects, github }: Pick<Snapshot, 'projects' | 'github'>, paths: string[]): GitHubPull | undefined {
    for (const path of paths) {
        const project = projects.find((entry) => entry.path === path);
        const pull = project?.github ? github.pulls.find((entry) => entry.repo === project.github && entry.branch === project.branch) : undefined;
        if (pull) return pull;
    }
    return undefined;
}

export const openUrl = (url: string) => void api.request('openExternal', url);

export async function startTask(task: GitHubTask, inWorktree: boolean): Promise<void> {
    const project = projectOf(getState().data.projects, task.repo);
    if (!project) return notice(t.lib.isNotOnThisMac(task.repo));
    if (inWorktree) notice(t.lib.creatingWorktree);
    const { kind, repo, number, title } = task;
    const terminal = await attempt(() => api.request('startTask', { task: { kind, repo, number, title }, project: project.path, inWorktree }));
    if (terminal) showView({ kind: 'terminal', id: terminal.id });
}

export function taskMenu(task: GitHubTask & { url: string }): MenuItem[] {
    const isHere = projectOf(getState().data.projects, task.repo) !== undefined;
    return [
        ...(isHere
            ? [
                  { label: t.lib.startClaude, run: () => void startTask(task, false) },
                  // A PR already has its branch, a new worktree for it would be a second one.
                  ...(task.kind === 'issue' ? [{ label: t.lib.startClaudeInItsOwn, run: () => void startTask(task, true) }] : []),
              ]
            : []),
        { label: t.lib.openInBrowser, run: () => openUrl(task.url), isNewGroup: true },
        { label: t.lib.copyAddress, run: () => void navigator.clipboard.writeText(task.url).then(() => notice(t.lib.addressCopied)) },
    ];
}

/** What Claude should do on a PR, depending on what is stuck there. */
export function pullRequestText({ repo, number, checks, openThreads, review }: GitHubPull): string {
    const todo = [checks === 'failed' ? t.lib.theChecksAreRedLook(number, repo) : '', openThreads > 0 || review === 'changes' ? t.lib.thereAreOpenCommentsRead(number, repo) : ''];
    return t.lib.pullRequestDontPushAnything(repo, number, todo.filter(Boolean).join(' ') || t.lib.takeALookAtWhere);
}
