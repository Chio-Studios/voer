import { useMemo, useRef } from 'react';
import type { GitHubIssue, GitHubPull, GitHubTask } from '../../shared/github.ts';
import { Labels, Tag, tint, useRepoColor } from '../github/parts.tsx';
import { BoardStatus, CommentForm } from '../github/TaskActions.tsx';
import { PullFacts, TaskText, useTaskDetail } from '../github/TaskDetail.tsx';
import { showView } from '../lib/actions.ts';
import { count, when } from '../lib/format.ts';
import { projectOf, shortRepo } from '../lib/github-text.ts';
import { Loading } from '../lib/Loading.tsx';
import { useStore } from '../lib/store.ts';
import { openUrl, startTask } from '../lib/tasks.ts';
import { pullReason } from '../lib/waiting.ts';
import { BackButton } from '../panels/BackButton.tsx';
import { Empty, Panel } from '../panels/Panel.tsx';
import { ViewTools } from '../panels/ViewTools.tsx';
import { Button } from '../ui/Button.tsx';
import { WatchButton } from '../watches/WatchButton.tsx';
import { t } from '../../texts/index.ts';

type Entry = GitHubPull | GitHubIssue;
const isPull = (entry: Entry): entry is GitHubPull => 'checks' in entry;

function Side({ entry, task, isOpen }: { entry: Entry; task: GitHubTask; isOpen: boolean }) {
    const project = useStore((state) => projectOf(state.data.projects, entry.repo));
    return (
        <Panel title={isPull(entry) ? t.panels.pullRequest : t.panels.issue}>
            <div className="sheet scroll">
                <div className="actions">
                    {project && isOpen && (
                        <Button icon="play" variant="primary" onClick={() => void startTask(task, false)}>
                            {t.panels.startClaude}
                        </Button>
                    )}
                    {project && isOpen && !isPull(entry) && (
                        <Button icon="branch" onClick={() => void startTask(task, true)}>
                            {t.panels.inItsOwnWorktree}
                        </Button>
                    )}
                    <Button icon="browser" onClick={() => openUrl(entry.url)}>
                        {t.panels.inTheBrowser}
                    </Button>
                    {isPull(entry) && <WatchButton target={{ kind: 'pull', repo: entry.repo, id: String(entry.number) }} isRunning={isOpen && entry.checks === 'running'} />}
                </div>
                <BoardStatus task={task} />
                <dl>
                    <dt>{t.panels.project}</dt>
                    <dd>
                        {project ? (
                            <Button variant="link" onClick={() => showView({ kind: 'project', id: project.path })}>
                                {project.name}
                            </Button>
                        ) : (
                            entry.repo
                        )}
                    </dd>
                    <dt>{t.panels.by}</dt>
                    <dd>{entry.author || t.panels.deleted}</dd>
                    <dt>{t.panels.created}</dt>
                    <dd>{when(entry.createdAt)}</dd>
                    <dt>{t.panels.lastUpdated}</dt>
                    <dd>{when(entry.updatedAt)}</dd>
                    {isPull(entry) && (
                        <>
                            <dt>{t.panels.branch}</dt>
                            <dd>{entry.branch}</dd>
                            <dt>{t.panels.size}</dt>
                            <dd className="task-foot">
                                <ins>+{entry.additions}</ins> <del>−{entry.deletions}</del> {t.panels.in} {count(entry.files, t.panels.file, t.panels.files)}
                            </dd>
                        </>
                    )}
                    {!isPull(entry) && entry.milestone && (
                        <>
                            <dt>{t.panels.milestone}</dt>
                            <dd>{entry.milestone}</dd>
                        </>
                    )}
                </dl>
            </div>
        </Panel>
    );
}

function OpenTask({ entry, isOpen, isBeside }: { entry: Entry; isOpen: boolean; isBeside: boolean }) {
    const { repo, number, title, labels } = entry;
    const kind = isPull(entry) ? 'pull' : 'issue';
    const task = useMemo((): GitHubTask => ({ kind, repo, number, title }), [kind, repo, number, title]);
    const { detail, error, add } = useTaskDetail(task);
    const colorOf = useRepoColor();
    const name = `${shortRepo(repo)} #${number}`;
    const reason = isPull(entry) ? pullReason(entry) : '';
    return (
        <div className="view note-view task-view" style={tint(colorOf(repo))}>
            <Panel
                title={name}
                heading={
                    <>
                        <BackButton isBeside={isBeside} />
                        <h2>{name}</h2>
                    </>
                }
                tools={<ViewTools isBeside={isBeside} />}
            >
                <div className="scroll reading">
                    <h1>{title}</h1>
                    <div className="task-tags">
                        {!isOpen && <Tag color="var(--fg3)">{t.panels.noLongerOpen}</Tag>}
                        {reason && <Tag color="var(--alert)">{reason}</Tag>}
                        {isPull(entry) && <PullFacts pull={entry} />}
                        <Labels labels={labels} />
                    </div>
                    {error && <Empty>{error}</Empty>}
                    {!detail && !error && <Loading rows={5} />}
                    {detail && <TaskText detail={detail} />}
                    {detail && isOpen && <CommentForm task={task} onComment={add} />}
                </div>
            </Panel>
            <Side entry={entry} task={task} isOpen={isOpen} />
        </div>
    );
}

/** An issue or PR shown large, just like sessions, projects and notes. Its id is its address. */
export function TaskView({ id, isBeside = false }: { id: string; isBeside?: boolean }) {
    const { pulls, issues } = useStore((state) => state.data.github);
    const found = [...pulls, ...issues].find((entry) => entry.url === id);
    // Just closed it is missing from the list, but should not vanish here unexpectedly.
    const last = useRef(found);
    if (found) last.current = found;
    return last.current ? <OpenTask entry={last.current} isOpen={found !== undefined} isBeside={isBeside} /> : null;
}
