import { keys } from '../lib/keys.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { closeGitHub } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { setState, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { Empty } from '../panels/Panel.tsx';
import { Loading } from '../lib/Loading.tsx';
import { filterTasks, sortTasks, taskFilters, taskOrders } from '../lib/task-order.ts';
import { setOptions, useOptions } from '../map/options.ts';
import { ShareBar } from '../lib/charts.tsx';
import { shortRepo } from '../lib/github-text.ts';
import { Board } from './Board.tsx';
import { latestBuilds } from '../lib/builds.ts';
import { BuildRow, DeployRow } from './BuildRows.tsx';
import { tint, useRepoColor } from './parts.tsx';
import { TaskCard } from './TaskCard.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Select } from '../ui/Select.tsx';
import { t } from '../../texts/index.ts';

const ACTIONS = 'actions';

/** PRs and issues as a drawer above whatever is open, on request a roadmap. Creating, commenting and closing issues and changing the roadmap status works here, everything else on GitHub itself. */
export function GitHubDrawer() {
    const { boards, pulls, issues, deploys, updatedAt, error } = useStore((state) => state.data.github);
    const hasOwn = useStore((state) => state.data.github.own.length > 0);
    const builds = useStore((state) => state.data.builds);
    const isFirst = useStore((state) => state.data.buildsAt === 0);
    const latest = useMemo(() => latestBuilds(builds), [builds]);
    const [chosen, setChosen] = useState('');
    const [filter, setFilter] = useState(useStore((state) => state.gitHubFilter));
    const { taskOrder: order, taskFilter } = useOptions();
    const colorOf = useRepoColor();
    const drawer = useRef<HTMLElement>(null);
    const [before] = useState(() => document.activeElement);
    useEffect(() => {
        drawer.current?.focus();
        return () => {
            void api.request('seeIssues');
            if (before instanceof HTMLElement && document.activeElement === document.body) before.focus();
        };
    }, []);
    const board = boards.find((entry) => entry.id === chosen);
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = ({ number, title, repo, labels }: (typeof pulls)[number] | (typeof issues)[number]) => words.every((word) => `#${number} ${title} ${repo} ${labels.map(({ name }) => name).join(' ')}`.toLowerCase().includes(word));
    const perRepo = Map.groupBy(filterTasks([...pulls, ...issues], taskFilter), ({ repo }) => repo);
    const slices = [...perRepo].map(([repo, entries]) => ({ key: repo, name: shortRepo(repo), amount: entries.length, color: colorOf(repo), onClick: () => setFilter(filter === shortRepo(repo) ? '' : shortRepo(repo)) })).sort((a, b) => b.amount - a.amount);
    const [shownPulls, shownIssues] = [sortTasks(pulls.filter(fits), order), sortTasks(issues.filter(fits), order)];
    return (
        <aside ref={drawer} className="github-drawer" tabIndex={-1} aria-label="GitHub">
            <header>
                <h2>{t.project.github}</h2>
                <Choice
                    label={t.project.whatToShow}
                    value={board ? 'board' : chosen}
                    options={[
                        ['', <><Icon name="pull" />{t.project.prsAndIssues}</>],
                        [ACTIONS, <><Icon name="play" />{t.project.actionsAndDeploys}</>],
                    ]}
                    onChange={setChosen}
                />
                {boards.length > 0 && (
                    <Select aria-label={t.project.roadmap} data-on={board ? '' : undefined} value={board?.id ?? ''} empty={t.project.roadmaps} options={boards.map(({ id, title }) => ({ value: id, label: title }))} onChange={setChosen} />
                )}
                {board && (
                    <Button icon="browser" onClick={() => openUrl(board.url)}>
                        {t.project.inTheBrowser}
                    </Button>
                )}
                <span className="gap" />
                <input type="search" aria-label={t.project.filter} placeholder={t.project.titleProjectLabel} value={filter} onChange={(event) => setFilter(event.target.value)} />
                {chosen === '' && <Select aria-label={t.project.show} value={taskFilter} options={taskFilters().map(([value, label]) => ({ value, label }))} onChange={(next) => setOptions({ taskFilter: next })} />}
                {chosen !== ACTIONS && <Select aria-label={t.project.sort} value={board && order === 'updated' ? 'important' : order} options={taskOrders().filter(([value]) => !board || value !== 'updated').map(([value, label]) => ({ value, label: board && value === 'important' ? t.project.asOnGithub : label }))} onChange={(next) => setOptions({ taskOrder: next })} />}
                {hasOwn && (
                    <Button icon="plus" variant="primary" title={keys('⌘N')} onClick={() => setState({ overlay: 'issue' })}>
                        {t.project.newIssue}
                    </Button>
                )}
                <CloseButton className="panel-icon" aria-label={t.project.closeGithub} title={t.project.gOrEsc} onClick={closeGitHub} />
            </header>
            {error && <Empty>{error}</Empty>}
            {!error && updatedAt === 0 && <Loading rows={8} />}
            {board && <Board key={board.id} id={board.id} filter={filter} order={order} />}
            {chosen === ACTIONS && (
                <div className="tasks scroll">
                    <section data-kind="pull" aria-label={t.project.actions}>
                        <h3>
                            {t.project.actions} <small>{latest.length}</small>
                        </h3>
                        <div className="build-repos">
                            {[...Map.groupBy(latest.filter(({ repo, name, title, branch }) => words.every((word) => `${repo} ${name} ${title} ${branch}`.toLowerCase().includes(word))), ({ repo }) => repo)].map(([repo, runs]) => (
                                <section key={repo} style={tint(colorOf(repo))}>
                                    <h4>{shortRepo(repo)}</h4>
                                    <ul className="build-rows">
                                        {runs.map((build) => (
                                            <BuildRow key={build.id} build={build} hasRepo={false} />
                                        ))}
                                    </ul>
                                </section>
                            ))}
                        </div>
                        {isFirst && <Loading rows={6} />}
                        {!isFirst && latest.length === 0 && <p className="quiet">{t.project.nothingHasRunHere}</p>}
                    </section>
                    <section data-kind="issue" aria-label={t.project.deploysAndVersions}>
                        <h3>
                            {t.project.deploysAndVersions} <small>{deploys.length}</small>
                        </h3>
                        <ul className="build-rows">
                            {deploys.map((deploy) => (
                                <DeployRow key={`${deploy.repo}${deploy.kind}${deploy.name}`} deploy={deploy} />
                            ))}
                        </ul>
                        {deploys.length === 0 && <p className="quiet">{t.project.nothingInTheLastTwo}</p>}
                    </section>
                </div>
            )}
            {!board && chosen !== ACTIONS && updatedAt > 0 && (
                <div className="tasks scroll">
                    <ShareBar label={t.project.openItemsPerProject} slices={slices} />
                    {taskFilter !== 'issue' && <section aria-label={t.project.pullRequests} data-kind="pull">
                        <h3>
                            {t.project.pullRequests} <small>{shownPulls.length}</small>
                        </h3>
                        <ul>
                            {shownPulls.map((pull) => (
                                <TaskCard key={pull.url} kind="pull" entry={pull} color={colorOf(pull.repo)} onRepo={setFilter} />
                            ))}
                        </ul>
                        {shownPulls.length === 0 && <p className="quiet">{t.project.noneOpen}</p>}
                    </section>}
                    {taskFilter !== 'pull' && <section aria-label={t.project.issues2} data-kind="issue">
                        <h3>
                            {t.project.issues2} <small>{shownIssues.length}</small>
                        </h3>
                        <ul>
                            {shownIssues.map((issue) => (
                                <TaskCard key={issue.url} kind="issue" entry={issue} color={colorOf(issue.repo)} onRepo={setFilter} />
                            ))}
                        </ul>
                        {shownIssues.length === 0 && <p className="quiet">{t.project.noneOpen}</p>}
                    </section>}
                </div>
            )}
        </aside>
    );
}
