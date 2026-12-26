import { useEffect, useState } from 'react';
import type { BoardColumn, BoardItem } from '../../shared/github.ts';
import { ShareBar } from '../lib/charts.tsx';
import { api, errorText } from '../lib/api.ts';
import { shortRepo } from '../lib/github-text.ts';
import { attempt } from '../lib/actions.ts';
import { notice, setState, type MenuItem } from '../lib/store.ts';
import { taskMenu } from '../lib/tasks.ts';
import { Loading } from '../lib/Loading.tsx';
import { Empty } from '../panels/Panel.tsx';
import { sortBoardItems, type TaskOrder } from '../lib/task-order.ts';
import { Labels, tint, useRepoColor } from './parts.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const DONE = /^(done|fertig|erledigt|closed)$/i;
const SHOWN = 60;

function BoardCard({ item, color, moves }: { item: BoardItem; color: string; moves: MenuItem[] }) {
    const { kind, repo, number, title, url, tags, labels } = item;
    const openMenu = (x: number, y: number) => setState({ menu: { x, y, title: kind === 'draft' ? title : `#${number} ${title}`, items: [...(kind === 'draft' ? [] : taskMenu({ kind, repo, number, title, url })), ...moves] } });
    return (
        <li>
            <Button
                className="board-card"
                data-closed={item.isClosed || undefined}
                style={tint(color)}
                onClick={(event) => openMenu(event.clientX, event.clientY)}
                onContextMenu={(event) => {
                    event.preventDefault();
                    openMenu(event.clientX, event.clientY);
                }}
            >
                <small>{kind === 'draft' ? t.project.draft : `${kind === 'pull' ? 'PR' : t.project.issue2} #${number}, ${shortRepo(repo)}`}</small>
                <span>{title}</span>
                <span className="task-tags">
                    <Labels labels={[...tags, ...labels.filter((label) => !tags.some((tag) => tag.name === label.name))]} />
                </span>
            </Button>
        </li>
    );
}

/** A roadmap with its columns. Empty columns stay narrow. */
export function Board({ id, filter, order }: { id: string; filter: string; order: TaskOrder }) {
    const [columns, setColumns] = useState<BoardColumn[]>();
    const [error, setError] = useState('');
    const colorOf = useRepoColor();
    useEffect(() => {
        let isCurrent = true;
        api.request('board', id).then(
            (next) => isCurrent && setColumns(next),
            (reason) => isCurrent && setError(errorText(reason)),
        );
        return () => {
            isCurrent = false;
        };
    }, [id]);
    const move = async (item: BoardItem, to: BoardColumn) => {
        const isDone = await attempt(() => api.request('setBoardStatus', { board: id, item: item.id, option: to.option }).then(() => true));
        if (!isDone) return;
        setColumns((current) => current?.map((column) => ({ ...column, items: [...column.items.filter((entry) => entry.id !== item.id), ...(column.option === to.option ? [item] : [])] })));
        notice(t.project.isNowIn(item.title, to.name));
    };
    const movesOf = (item: BoardItem, from: string): MenuItem[] => (columns ?? []).filter(({ name, option }) => option && name !== from).map((to, index) => ({ label: t.project.to(to.name), run: () => void move(item, to), isNewGroup: index === 0 }));
    if (error) return <Empty>{error}</Empty>;
    if (!columns) return <Loading rows={8} label={t.project.roadmapIsLoading} />;
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const textOf = (item: BoardItem) => `${item.number} ${item.title} ${item.repo} ${[...item.tags, ...item.labels].map(({ name }) => name).join(' ')}`.toLowerCase();
    return (
        <>
        <div className="board-share">
            <ShareBar label={t.project.stateOfTheRoadmap} slices={columns.map(({ name, color, items }) => ({ key: name, name, color, amount: items.length }))} />
        </div>
        <div className="board">
            {columns.map(({ name, color, items }) => {
                const hits = items.filter((item) => words.every((word) => textOf(item).includes(word)));
                // Finished items grow endlessly, the newest are at the end on GitHub.
                const shown = sortBoardItems(DONE.test(name) ? hits.slice(-SHOWN).reverse() : hits, order);
                return (
                    <section key={name} aria-label={name} data-empty={hits.length === 0 || undefined} style={tint(color)}>
                        <h3>
                            {name} <small>{hits.length}</small>
                        </h3>
                        <ul className="scroll">
                            {shown.map((item) => (
                                <BoardCard key={item.id} item={item} color={colorOf(item.repo)} moves={movesOf(item, name)} />
                            ))}
                        </ul>
                    </section>
                );
            })}
        </div>
        </>
    );
}
