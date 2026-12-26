import type { GitHubIssue, GitHubPull } from '../../shared/github.ts';
import { byAlphabet } from '../../shared/words.ts';
import { t } from '../../texts/index.ts';
import { shortRepo } from './github-text.ts';
import { pullReason } from './waiting.ts';

export type TaskOrder = 'important' | 'updated' | 'newest' | 'repo';
export type TaskFilter = 'all' | 'issue' | 'pull';
export type TaskEntry = GitHubPull | GitHubIssue;

export const taskOrders = (): [TaskOrder, string][] => [
    ['important', t.project.importantFirst],
    ['updated', t.project.lastChanged],
    ['newest', t.project.newest],
    ['repo', t.project.byProject],
];

export const taskFilters = (): [TaskFilter, string][] => [
    ['all', t.project.everything],
    ['issue', t.project.onlyIssues],
    ['pull', t.project.onlyPrs],
];

export const isPull = (entry: TaskEntry): entry is GitHubPull => 'checks' in entry;

const BOT = /^(dependabot|dependabot-preview|renovate|renovate-bot)(\[bot\])?$/i;
const BOT_BRANCH = /^(dependabot|renovate)\//i;
/** An automatic update of dependencies. With red checks someone has to look at it after all. */
export const isQuietUpdate = (entry: TaskEntry): boolean => isPull(entry) && (BOT.test(entry.author) || BOT_BRANCH.test(entry.branch)) && entry.checks !== 'failed';

export function filterTasks<T extends TaskEntry>(entries: T[], filter: TaskFilter): T[] {
    return filter === 'all' ? entries : entries.filter((entry) => isPull(entry) === (filter === 'pull'));
}

const rank = (entry: TaskEntry) => (isPull(entry) ? (pullReason(entry) ? 2 : 1) : 0);
const byUpdate = (a: TaskEntry, b: TaskEntry) => b.updatedAt - a.updatedAt;
const byImportance = (a: TaskEntry, b: TaskEntry) => rank(b) - rank(a) || byUpdate(a, b);
const ORDERS: Record<TaskOrder, (a: TaskEntry, b: TaskEntry) => number> = {
    important: byImportance,
    updated: byUpdate,
    newest: (a, b) => b.createdAt - a.createdAt,
    repo: (a, b) => byAlphabet(shortRepo(a.repo), shortRepo(b.repo)) || byAlphabet(a.repo, b.repo) || byImportance(a, b),
};

export const sortTasks = <T extends TaskEntry>(entries: T[], order: TaskOrder): T[] => entries.toSorted(ORDERS[order] ?? byImportance);

/** Roadmap entries carry no dates, without a matching order they stay the way GitHub delivers them. */
export function sortBoardItems<T extends { repo: string; number: number }>(items: T[], order: TaskOrder): T[] {
    if (order === 'important' || order === 'updated') return items;
    return items.toSorted((a, b) => (order === 'repo' ? byAlphabet(shortRepo(a.repo), shortRepo(b.repo)) : 0) || b.number - a.number);
}
