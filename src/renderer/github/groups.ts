import type { BoardColumn } from '../../shared/github.ts';
import type { Snapshot } from '../../shared/types.ts';
import { byAlphabet } from '../../shared/words.ts';
import { shortRepo } from '../lib/github-text.ts';
import { isPull, isQuietUpdate, sortTasks, type TaskEntry, type TaskOrder } from '../lib/task-order.ts';
import { pullReason } from '../lib/waiting.ts';

/** A group this much longer than its first part is cut, otherwise “show more” would only save a row or two. */
const FEW = 6;
const CUT_FROM = FEW + 2;

export interface TaskGroup {
    repo: string;
    entries: TaskEntry[];
    /** A session is open there. */
    isLive: boolean;
}

export interface TaskGroups {
    /** Needs something from the person, no matter in which project. */
    needed: TaskEntry[];
    groups: TaskGroup[];
    /** Automatic updates of all projects. */
    updates: TaskEntry[];
}

/** Why an entry needs something from you. With issues the app does not know that. */
export const reasonOf = (entry: TaskEntry): string => (isPull(entry) ? pullReason(entry) : '');

/** Nothing is in the way any more. All other reasons are something to do. */
export const toneOf = (entry: TaskEntry): 'good' | 'alert' => (isPull(entry) && !entry.wantsReview && entry.review === 'approved' && entry.checks !== 'failed' && entry.openThreads === 0 ? 'good' : 'alert');

const wordsOf = (filter: string) => filter.toLowerCase().split(/\s+/).filter(Boolean);
export const matchesWords = (filter: string, text: string): boolean => wordsOf(filter).every((word) => text.toLowerCase().includes(word));

export const searchTasks = (entries: TaskEntry[], filter: string): TaskEntry[] => entries.filter(({ number, title, repo, labels }) => matchesWords(filter, `#${number} ${title} ${repo} ${labels.map(({ name }) => name).join(' ')}`));

/** Repos with an open session. Every session counts for the one project it works on, the master for none. */
export function liveRepos({ sessions, remotes, terminals, projects, settings }: Pick<Snapshot, 'sessions' | 'remotes' | 'terminals' | 'projects' | 'settings'>): string[] {
    const master = terminals.find(({ role }) => role === 'master')?.sessionId;
    const own = sessions
        .filter(({ id, state }) => state !== 'ended' && id !== master)
        .map(({ id, repos }) => terminals.find(({ sessionId }) => sessionId === id)?.project ?? repos.find((repo) => repo !== settings.workspace));
    const here = own.flatMap((path) => projects.find((project) => project.path === path)?.github ?? []);
    const elsewhere = remotes.filter(({ state, isAway }) => state !== 'ended' && !isAway).flatMap(({ github }) => github ?? []);
    return [...new Set([...here, ...elsewhere])].filter(Boolean).toSorted();
}

export function groupTasks(entries: TaskEntry[], order: TaskOrder, live: readonly string[]): TaskGroups {
    const ranked = sortTasks(entries, order);
    const needed = ranked.filter((entry) => reasonOf(entry));
    const rest = ranked.filter((entry) => !reasonOf(entry));
    const groups = [...Map.groupBy(rest.filter((entry) => !isQuietUpdate(entry)), ({ repo }) => repo)].map(([repo, own]) => ({ repo, entries: own, isLive: live.includes(repo) }));
    const latest = ({ entries: own }: TaskGroup) => Math.max(...own.map((entry) => (order === 'newest' ? entry.createdAt : entry.updatedAt)));
    const byName = (a: TaskGroup, b: TaskGroup) => byAlphabet(shortRepo(a.repo), shortRepo(b.repo)) || byAlphabet(a.repo, b.repo);
    const byTime = (a: TaskGroup, b: TaskGroup) => (order === 'important' ? Number(b.isLive) - Number(a.isLive) : 0) || latest(b) - latest(a);
    return { needed, groups: groups.toSorted(order === 'repo' ? byName : byTime), updates: rest.filter(isQuietUpdate) };
}

/** While searching everything with hits is open. Otherwise the person's own choice counts, and without one only what is worked on is open. */
export const isGroupOpen = (choice: boolean | undefined, isLive: boolean, isSearching: boolean): boolean => isSearching || (choice ?? isLive);

export const shownOf = <T>(entries: T[], isAll: boolean): T[] => (isAll || entries.length < CUT_FROM ? entries : entries.slice(0, FEW));

/** A roadmap after one of its entries got another status. */
export function placedIn(columns: BoardColumn[], item: string, option: string): BoardColumn[] {
    const moved = columns.flatMap(({ items }) => items).find(({ id }) => id === item);
    if (!moved) return columns;
    return columns.map((column) => ({ ...column, items: [...column.items.filter(({ id }) => id !== item), ...(column.option === option ? [moved] : [])] }));
}
