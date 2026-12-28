import { Fragment } from 'react';
import type { BoardColumn, BoardItem } from '../../shared/github.ts';
import { ShareBar } from '../lib/charts.tsx';
import { shortRepo } from '../lib/github-text.ts';
import { Loading } from '../lib/Loading.tsx';
import { useStore, type MenuItem } from '../lib/store.ts';
import { sortBoardItems, type TaskEntry } from '../lib/task-order.ts';
import { taskMenu } from '../lib/tasks.ts';
import { useOptions } from '../map/options.ts';
import { Empty } from '../panels/Panel.tsx';
import { useFolds } from './folds.ts';
import { isGroupOpen, matchesWords } from './groups.ts';
import { ListRow } from './ListRow.tsx';
import { Labels, useRepoColor, withTags } from './parts.tsx';
import { openMenu } from './rows.ts';
import { Inline, Lonely, Split } from './Split.tsx';
import { TaskGroup } from './TaskGroup.tsx';
import { TaskPane } from './TaskPane.tsx';
import { TaskRow } from './TaskRow.tsx';
import { useBoard } from './useBoard.ts';
import { t } from '../../texts/index.ts';

const DONE = /^(done|fertig|erledigt|closed)$/i;
const MOST_DONE = 60;
const textOf = ({ number, title, repo, tags, labels }: BoardItem) => `#${number} ${title} ${repo} ${[...tags, ...labels].map(({ name }) => name).join(' ')}`;

/** Something the app has no details about: a draft, something closed, or from a repo that is not among one's own. */
function OtherRow({ item, color, moves }: { item: BoardItem; color: string; moves: MenuItem[] }) {
    const { id, kind, repo, number, title, url, isClosed, tags, labels } = item;
    const isDraft = kind === 'draft';
    const items = [...(isDraft ? [] : taskMenu({ kind, repo, number, title, url })), ...moves];
    const name = isDraft ? title : `#${number} ${title}`;
    return (
        <ListRow
            id={id}
            icon={isDraft ? 'note' : kind}
            color={color}
            title={title}
            hint={isDraft ? title : `${shortRepo(repo)} ${name}`}
            isDone={isClosed}
            onPress={(event) => openMenu(event, name, items)}
            onMenu={(event) => openMenu(event, name, items)}
            facts={
                <>
                    <span className="gh-row-labels">
                        <Labels labels={withTags(tags, labels).slice(0, 2)} />
                    </span>
                    <span className="gh-row-note">{isDraft ? t.project.draft : shortRepo(repo)}</span>
                </>
            }
        />
    );
}

/** A roadmap, one group per status. */
export function RoadmapTab({ id, isWide }: { id: string; isWide: boolean }) {
    const { columns, error, round, move, follow } = useBoard(id);
    const { pulls, issues } = useStore((state) => state.data.github);
    const fresh = useStore((state) => state.data.freshIssues);
    const filter = useStore((state) => state.gitHubFilter);
    const selected = useStore((state) => state.gitHubTask);
    const { taskOrder } = useOptions();
    const colorOf = useRepoColor();
    const [folds, fold] = useFolds();
    if (error) return <Empty>{error}</Empty>;
    if (!columns) return <Loading rows={8} label={t.project.roadmapIsLoading} />;
    const known = new Map<string, TaskEntry>([...pulls, ...issues].map((entry) => [entry.url, entry]));
    const isSearching = filter.trim() !== '';
    const open = known.get(selected);
    const tags = columns.flatMap(({ items }) => items).find(({ url }) => url === selected)?.tags;
    const pane = open && <TaskPane key={open.url} entry={open} tags={tags} color={colorOf(open.repo)} round={round} onMoved={follow} />;
    const movesOf = (item: BoardItem, from: BoardColumn): MenuItem[] => columns.filter(({ name, option }) => option && name !== from.name).map((to, index) => ({ label: t.project.to(to.name), run: () => void move(item, to), isNewGroup: index === 0 }));
    const groups = columns.map((column) => {
        const hits = column.items.filter((item) => matchesWords(filter, textOf(item)));
        const isDone = DONE.test(column.name);
        // Finished items grow endlessly, the newest are at the end on GitHub.
        return { column, isDone, amount: hits.length, items: sortBoardItems(isDone ? hits.slice(-MOST_DONE).reverse() : hits, taskOrder) };
    });
    const shown = groups.filter(({ amount }) => amount > 0);
    return (
        <Split pane={isWide && pane}>
            {!isWide && open && !shown.some(({ items }) => items.some(({ url }) => url === selected)) && <Lonely>{pane}</Lonely>}
            <ShareBar label={t.project.stateOfTheRoadmap} slices={columns.map(({ name, color, items }) => ({ key: name, name, color, amount: items.length }))} />
            {shown.map(({ column, isDone, amount, items }) => (
                <TaskGroup key={column.name} name={column.name} color={column.color} amount={amount} entries={items} isSelected={({ url }) => known.has(url) && url === selected} isOpen={isGroupOpen(folds[`${id} ${column.name}`], !isDone, isSearching)} isSearching={isSearching} onFold={(isOpen) => fold(`${id} ${column.name}`, isOpen)}>
                    {(item) => {
                        const entry = known.get(item.url);
                        const moves = movesOf(item, column);
                        if (!entry) return <OtherRow key={item.id} item={item} color={colorOf(item.repo)} moves={moves} />;
                        return (
                            <Fragment key={item.id}>
                                <TaskRow entry={entry} color={colorOf(entry.repo)} isSelected={entry.url === selected} isFresh={fresh.includes(entry.url)} hasRepo tags={item.tags} moves={moves} />
                                {!isWide && entry.url === selected && <Inline>{pane}</Inline>}
                            </Fragment>
                        );
                    }}
                </TaskGroup>
            ))}
            {shown.length === 0 && <p className="quiet">{isSearching ? t.project.nothingFound : t.project.roadmapIsEmpty}</p>}
        </Split>
    );
}
