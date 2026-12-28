import { useMemo, useState } from 'react';
import type { ProjectDisk } from '../../shared/project.ts';
import { BuildRow, DeployRow } from '../github/BuildRows.tsx';
import { openGitHubFor, showSession, showView } from '../lib/actions.ts';
import { latestBuilds } from '../lib/builds.ts';
import { count, when } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { STATE_TEXT } from '../lib/tabs.ts';
import { pullReason } from '../lib/waiting.ts';
import { isUrgent } from '../overview/facts.ts';
import { Island } from '../panels/Island.tsx';
import { Button } from '../ui/Button.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

const FEW_TASKS = 6;
const FEW_BUILDS = 5;

export function SessionsIsland({ places }: { places: string[] }) {
    const sessions = useStore((state) => state.data.sessions);
    const statuses = useStore((state) => state.data.statuses);
    const [isAll, setAll] = useState(false);
    const own = useMemo(() => sessions.filter((session) => !session.lead && session.repos.some((repo) => places.includes(repo))), [sessions, places.join()]);
    const open = own.filter((session) => session.state !== 'ended');
    const earlier = own.length - open.length;
    return (
        <Island title={t.project.sessions} fact={[t.project.open(open.length), earlier > 0 && count(earlier, t.project.earlier, t.project.earlier)].filter(Boolean).join(', ')}>
            <ul className="island-rows">
                {(isAll ? own : open).map((session) => {
                    const context = statuses.find((status) => status.sessionId === session.id)?.contextUsed;
                    return (
                        <li key={session.id}>
                            <Button onClick={() => showSession(session.id)}>
                                <StateSign state={session.state} steps={session.toolCount} />
                                <span>{session.title}</span>
                                <small>
                                    {session.state === 'ended' ? when(session.updatedAt) : STATE_TEXT[session.state]}
                                    {context !== undefined && session.state !== 'ended' && `, ${t.project.contextUsed(Math.round(context))}`}
                                </small>
                            </Button>
                        </li>
                    );
                })}
            </ul>
            {earlier > 0 && (
                <Button variant="link" onClick={() => setAll(!isAll)}>
                    {isAll ? t.project.showOnlyOpenOnes : t.project.showEarlierOnes}
                </Button>
            )}
        </Island>
    );
}

export function GitHubIsland({ repo }: { repo: string }) {
    const { pulls, issues } = useStore((state) => state.data.github);
    const [ownPulls, ownIssues] = [pulls.filter((pull) => pull.repo === repo), issues.filter((issue) => issue.repo === repo).sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)) || b.updatedAt - a.updatedAt)];
    if (ownPulls.length + ownIssues.length === 0) return null;
    return (
        <Island title="GitHub" fact={[ownPulls.length > 0 && count(ownPulls.length, 'PR', 'PRs'), ownIssues.length > 0 && count(ownIssues.length, t.project.issue, t.project.issues)].filter(Boolean).join(', ')}>
            <ul className="island-rows">
                {ownPulls.map((pull) => (
                    <li key={pull.url}>
                        <Button onClick={() => showView({ kind: 'task', id: pull.url })}>
                            <i className={`dot ${pull.checks === 'failed' ? 'asks' : pull.checks === 'ok' ? 'ready' : ''}`} />
                            <span>
                                #{pull.number} {pull.title}
                            </span>
                            <small>{pullReason(pull) || 'PR'}</small>
                        </Button>
                    </li>
                ))}
                {ownIssues.slice(0, FEW_TASKS).map((issue) => (
                    <li key={issue.url}>
                        <Button onClick={() => showView({ kind: 'task', id: issue.url })}>
                            <i className={`dot ${isUrgent(issue) ? 'asks' : ''}`} />
                            <span>
                                #{issue.number} {issue.title}
                            </span>
                            <small>{isUrgent(issue) ? t.project.urgent : when(issue.updatedAt)}</small>
                        </Button>
                    </li>
                ))}
            </ul>
            {ownIssues.length > FEW_TASKS && (
                <Button variant="link" onClick={() => openGitHubFor(repo)}>
                    {ownIssues.length - FEW_TASKS} {t.project.showMore}
                </Button>
            )}
        </Island>
    );
}

export function BuildsIsland({ repo }: { repo: string }) {
    const builds = useStore((state) => state.data.builds);
    const deploys = useStore((state) => state.data.github.deploys);
    const own = useMemo(() => latestBuilds(builds.filter((build) => build.repo === repo)).slice(0, FEW_BUILDS), [builds, repo]);
    const shipped = deploys.filter((deploy) => deploy.repo === repo).slice(0, FEW_BUILDS);
    if (own.length + shipped.length === 0) return null;
    return (
        <Island title={t.project.buildsAndDeploys}>
            <ul className="build-rows">
                {own.map((build) => (
                    <BuildRow key={build.id} build={build} hasRepo={false} />
                ))}
                {shipped.map((deploy) => (
                    <DeployRow key={`${deploy.kind}${deploy.name}`} deploy={deploy} hasRepo={false} />
                ))}
            </ul>
        </Island>
    );
}

export function CommitsIsland({ commits, onShow }: { commits: ProjectDisk['commits']; onShow: (sha: string) => void }) {
    if (commits.length === 0) return null;
    return (
        <Island title={t.project.latestCommits}>
            <ul className="island-rows">
                {commits.map(({ sha, subject, at }) => (
                    <li key={sha}>
                        <Button title={t.project.showsWhatChanged(subject)} onClick={() => onShow(sha)}>
                            <span>{subject}</span>
                            <small>{when(at)}</small>
                        </Button>
                    </li>
                ))}
            </ul>
        </Island>
    );
}
