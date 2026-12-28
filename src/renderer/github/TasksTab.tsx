import { Fragment, useMemo } from 'react';
import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { filterTasks, isPull, type TaskEntry } from '../lib/task-order.ts';
import { shortRepo } from '../lib/github-text.ts';
import { useOptions } from '../map/options.ts';
import { useFolds } from './folds.ts';
import { groupTasks, isGroupOpen, liveRepos, searchTasks } from './groups.ts';
import { useRepoColor } from './parts.tsx';
import { Inline, Lonely, Split } from './Split.tsx';
import { TaskGroup } from './TaskGroup.tsx';
import { TaskPane } from './TaskPane.tsx';
import { TaskRow } from './TaskRow.tsx';
import { t } from '../../texts/index.ts';

const UPDATES = 'updates';

/** Joined into a string, because the state changes about every second and the projects hardly ever. */
function useLiveRepos(): string[] {
    const live = useStore((state) => liveRepos(state.data).join('\n'));
    return useMemo(() => live.split('\n').filter(Boolean), [live]);
}

function amountText(entries: TaskEntry[]): string {
    const pulls = entries.filter(isPull).length;
    const issues = entries.length - pulls;
    return [issues > 0 && count(issues, t.project.issue, t.project.issues), pulls > 0 && count(pulls, 'PR', 'PRs')].filter(Boolean).join(', ');
}

/** What needs the person first, below it everything open per project. */
export function TasksTab({ isWide }: { isWide: boolean }) {
    const { pulls, issues } = useStore((state) => state.data.github);
    const fresh = useStore((state) => state.data.freshIssues);
    const filter = useStore((state) => state.gitHubFilter);
    const selected = useStore((state) => state.gitHubTask);
    const { taskOrder, taskFilter } = useOptions();
    const live = useLiveRepos();
    const colorOf = useRepoColor();
    const [folds, fold] = useFolds();
    const all = useMemo(() => [...pulls, ...issues], [pulls, issues]);
    const hits = useMemo(() => searchTasks(filterTasks(all, taskFilter), filter), [all, taskFilter, filter]);
    const { needed, groups, updates } = useMemo(() => groupTasks(hits, taskOrder, live), [hits, taskOrder, live]);
    const isSearching = filter.trim() !== '';
    const open = all.find(({ url }) => url === selected);
    const pane = open && <TaskPane key={open.url} entry={open} color={colorOf(open.repo)} />;
    const isSelected = ({ url }: TaskEntry) => url === selected;
    const row = (hasRepo: boolean) => (entry: TaskEntry) => (
        <Fragment key={entry.url}>
            <TaskRow entry={entry} color={colorOf(entry.repo)} isSelected={entry.url === selected} isFresh={fresh.includes(entry.url)} hasRepo={hasRepo} />
            {!isWide && entry.url === selected && <Inline>{pane}</Inline>}
        </Fragment>
    );
    return (
        <Split pane={isWide && pane}>
            {!isWide && open && !hits.includes(open) && <Lonely>{pane}</Lonely>}
            {needed.length > 0 && (
                <section className="gh-needed" aria-label={t.project.needsYou}>
                    <h3>
                        {t.project.needsYou} <small>{needed.length}</small>
                    </h3>
                    <ul>{needed.map(row(true))}</ul>
                </section>
            )}
            {groups.map(({ repo, entries, isLive }) => (
                <TaskGroup key={repo} name={shortRepo(repo)} hint={repo} color={colorOf(repo)} amount={amountText(entries)} entries={entries} isLive={isLive} isSelected={isSelected} isOpen={isGroupOpen(folds[repo], isLive, isSearching)} isSearching={isSearching} onFold={(isOpen) => fold(repo, isOpen)}>
                    {row(false)}
                </TaskGroup>
            ))}
            {updates.length > 0 && (
                <TaskGroup name={t.project.automaticUpdatesGroup} color="var(--fg3)" amount={updates.length} entries={updates} isSelected={isSelected} isOpen={isGroupOpen(folds[UPDATES], false, isSearching)} isSearching={isSearching} onFold={(isOpen) => fold(UPDATES, isOpen)}>
                    {row(true)}
                </TaskGroup>
            )}
            {hits.length === 0 && <p className="quiet">{isSearching ? t.project.nothingFound : t.project.nothingOpenHere}</p>}
        </Split>
    );
}
