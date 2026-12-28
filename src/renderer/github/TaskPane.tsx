import { useEffect, useState } from 'react';
import type { BoardPlace, GitHubLabel, GitHubTask } from '../../shared/github.ts';
import { showView } from '../lib/actions.ts';
import { count, when } from '../lib/format.ts';
import { shortRepo } from '../lib/github-text.ts';
import { Loading } from '../lib/Loading.tsx';
import { setState } from '../lib/store.ts';
import { isPull, type TaskEntry } from '../lib/task-order.ts';
import { openUrl, taskMenu } from '../lib/tasks.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { WatchButton } from '../watches/WatchButton.tsx';
import { reasonOf, toneOf } from './groups.ts';
import { Labels, Tag, tint, withTags } from './parts.tsx';
import { openMenu } from './rows.ts';
import { BoardStatus, CommentForm } from './TaskActions.tsx';
import { PullFacts, TaskText, useTaskDetail } from './TaskDetail.tsx';
import { taskOf } from './TaskRow.tsx';
import { t } from '../../texts/index.ts';

/** Whoever holds an arrow key down passes many entries, GitHub is only asked about the one they stop at. */
const PAUSE = 180;

interface ContentProps {
    task: GitHubTask;
    /** Goes up when the status was changed in the list, then it is read again. */
    round: number;
    onMoved?: ((place: BoardPlace) => void) | undefined;
}

function Content({ task, round, onMoved }: ContentProps) {
    const { detail, error, add } = useTaskDetail(task);
    if (error) return <p className="quiet">{error}</p>;
    if (!detail) return <Loading rows={3} />;
    return (
        <>
            <BoardStatus key={round} task={task} onMoved={onMoved} />
            <div className="gh-text">
                <TaskText detail={detail} />
            </div>
            <CommentForm task={task} onComment={add} />
        </>
    );
}

function LaterContent(props: ContentProps) {
    const [isDue, setDue] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setDue(true), PAUSE);
        return () => clearTimeout(timer);
    }, []);
    return isDue ? <Content {...props} /> : <Loading rows={3} />;
}

/** Everything about one PR or issue, where it can also be edited. */
export function TaskPane({ entry, color, tags = [], round = 0, onMoved }: { entry: TaskEntry; color: string; tags?: GitHubLabel[] | undefined; round?: number; onMoved?: ContentProps['onMoved'] }) {
    const { repo, number, title, url, author, comments, createdAt, updatedAt, labels } = entry;
    const task = taskOf(entry);
    const pull = isPull(entry) ? entry : undefined;
    const milestone = isPull(entry) ? '' : entry.milestone;
    const reason = reasonOf(entry);
    const name = `#${number} ${title}`;
    return (
        <article className="gh-pane scroll" style={tint(color)} aria-label={t.project.detailsOf(name)}>
            <div className="gh-pane-top">
                <Button variant="link" title={t.project.only(repo)} onClick={() => setState({ gitHubTab: 'tasks', gitHubFilter: shortRepo(repo) })}>
                    {shortRepo(repo)}
                </Button>
                <span>
                    #{number}, {pull ? 'PR' : t.project.issue2}
                </span>
                <CloseButton className="panel-icon" aria-label={t.project.closeDetails} title={`${t.project.closeDetails} (Esc)`} onClick={() => setState({ gitHubTask: '' })} />
            </div>
            <h3>{title}</h3>
            {reason && <p className="gh-row-reason" data-tone={toneOf(entry)}>{reason}</p>}
            <div className="chips">
                <Button icon="play" variant="primary" aria-haspopup="menu" onClick={(event) => openMenu(event, name, taskMenu(task))}>
                    {t.project.start}
                </Button>
                <Button icon="browser" onClick={() => openUrl(url)}>
                    {t.project.inTheBrowser}
                </Button>
                <Button icon="expand" onClick={() => showView({ kind: 'task', id: url })}>
                    {t.project.openLarge}
                </Button>
                {pull && <WatchButton target={{ kind: 'pull', repo, id: String(number) }} isRunning={pull.checks === 'running'} />}
            </div>
            <div className="task-tags">
                {pull && <PullFacts pull={pull} />}
                {milestone && <Tag color="var(--accent)" title={t.project.milestone}>{milestone}</Tag>}
                <Labels labels={withTags(tags, labels)} />
            </div>
            <p className="task-foot">
                {author && <span>{author}</span>}
                {pull && (
                    <span>
                        <ins>+{pull.additions}</ins> <del>−{pull.deletions}</del> {t.project.in} {count(pull.files, t.project.file, t.project.files)}
                    </span>
                )}
                {comments > 0 && <span>{count(comments, t.project.comment3, t.project.comments)}</span>}
                <span>{t.project.created(when(createdAt))}</span>
                <span>{t.project.lastChangedAt(when(updatedAt))}</span>
            </p>
            <LaterContent key={url} task={task} round={round} onMoved={onMoved} />
        </article>
    );
}
