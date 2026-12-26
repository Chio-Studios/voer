import { useState } from 'react';
import type { GitHubIssue, GitHubPull, GitHubTask } from '../../shared/github.ts';
import { showView } from '../lib/actions.ts';
import { count, when } from '../lib/format.ts';
import { shortRepo } from '../lib/github-text.ts';
import { Loading } from '../lib/Loading.tsx';
import { setState, useStore } from '../lib/store.ts';
import { openUrl, taskMenu } from '../lib/tasks.ts';
import { pullReason } from '../lib/waiting.ts';
import { Labels, Tag, tint } from './parts.tsx';
import { BoardStatus, CommentForm } from './TaskActions.tsx';
import { PullFacts, TaskText, useTaskDetail } from './TaskDetail.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { WatchButton } from '../watches/WatchButton.tsx';
import { t } from '../../texts/index.ts';

function Detail({ task }: { task: GitHubTask }) {
    const { detail, error, add } = useTaskDetail(task);
    if (error) return <p className="quiet">{error}</p>;
    if (!detail) return <Loading rows={3} />;
    return (
        <>
            <BoardStatus task={task} />
            <div className="task-detail">
                <TaskText detail={detail} />
            </div>
            <CommentForm task={task} onComment={add} />
        </>
    );
}

/** A PR or issue. A click unfolds description and comments, where it can also be edited. */
export function TaskCard({ kind, entry, color, onRepo }: { kind: GitHubTask['kind']; entry: GitHubPull | GitHubIssue; color: string; onRepo: (repo: string) => void }) {
    const [isOpen, setOpen] = useState(false);
    const { repo, number, title, url, labels, comments, author, createdAt, updatedAt } = entry;
    const task = { kind, repo, number, title, url };
    const pull = 'checks' in entry ? entry : undefined;
    const milestone = 'milestone' in entry ? entry.milestone : '';
    const isFresh = useStore((state) => state.data.freshIssues.includes(url));
    const reason = pull ? pullReason(pull) : '';
    const openMenu = (x: number, y: number) => setState({ menu: { x, y, title: `#${number} ${title}`, items: taskMenu(task) } });
    return (
        <li
            className="task-card"
            data-kind={kind}
            data-open={isOpen || undefined}
            style={tint(color)}
            onContextMenu={(event) => {
                event.preventDefault();
                openMenu(event.clientX, event.clientY);
            }}
        >
            <div className="task-top">
                <Button className="task-repo" title={t.project.only(repo)} onClick={() => onRepo(shortRepo(repo))}>
                    {shortRepo(repo)}
                </Button>
                <span>#{number}</span>
                {isFresh && <Tag color="var(--accent)">{t.project.new}</Tag>}
                {reason && <strong>{reason}</strong>}
                <time title={t.project.created(when(createdAt))}>{when(updatedAt)}</time>
                {isOpen && <CloseButton className="panel-icon" aria-label={t.project.collapse} title={t.project.collapse} onClick={() => setOpen(false)} />}
            </div>
            <Button className="task-title" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
                {title}
            </Button>
            <div className="task-tags">
                {pull && <PullFacts pull={pull} />}
                {milestone && <Tag color="var(--accent)" title={t.project.milestone}>{milestone}</Tag>}
                <Labels labels={labels} />
            </div>
            {isOpen && <Detail task={task} />}
            <div className="task-foot">
                {author && <span>{author}</span>}
                {pull && (
                    <span title={count(pull.files, t.project.file, t.project.files)}>
                        <span className="share-bar pull-size">
                            <i style={{ ...tint('var(--green)'), flexGrow: pull.additions }} />
                            <i style={{ ...tint('var(--alert)'), flexGrow: pull.deletions }} />
                        </span>
                        <ins>+{pull.additions}</ins> <del>−{pull.deletions}</del> {t.project.in} {count(pull.files, t.project.file, t.project.files)}
                    </span>
                )}
                {comments > 0 && <span>{count(comments, t.project.comment3, t.project.comments)}</span>}
                <span className="task-actions">
                    {pull && <WatchButton target={{ kind: 'pull', repo, id: String(number) }} isRunning={pull.checks === 'running'} />}
                    <Button icon="expand" onClick={() => showView({ kind: 'task', id: url })}>
                        {t.project.openLarge}
                    </Button>
                    <Button icon="browser" onClick={() => openUrl(url)}>
                        {t.project.inTheBrowser}
                    </Button>
                    <Button icon="play" variant="primary" onClick={(event) => openMenu(event.clientX, event.clientY)}>
                        {t.project.start}
                    </Button>
                </span>
            </div>
        </li>
    );
}
