import type { GitHubBuild, GitHubDeploy } from '../../shared/github.ts';
import { start } from '../lib/actions.ts';
import { BUILD_COLORS, BUILD_TEXT, fixText } from '../lib/builds.ts';
import { duration, when } from '../lib/format.ts';
import { projectOf, shortRepo } from '../lib/github-text.ts';
import { getState } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { Row } from '../widgets/Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { WatchButton } from '../watches/WatchButton.tsx';
import { t } from '../../texts/index.ts';

const Dot = ({ state }: { state: GitHubBuild['state'] }) => <i className={`dot build-${state}`} style={{ background: BUILD_COLORS[state] }} title={BUILD_TEXT[state]} />;

/** A run of GitHub Actions. If it is red, Claude can look at it right away. */
export function BuildRow({ build, hasRepo = true }: { build: GitHubBuild; hasRepo?: boolean }) {
    const { repo, name, title, branch, state, startedAt, updatedAt, url } = build;
    const time = state === 'running' ? t.project.for(duration(Date.now() - startedAt) || t.project.aMoment) : `${when(updatedAt)}, ${duration(updatedAt - startedAt) || t.project.atOnce}`;
    return (
        <Row mark={<Dot state={state} />} title={hasRepo ? `${shortRepo(repo)}: ${name}` : name} note={`${BUILD_TEXT[state]}, ${branch}, ${time}`} hint={title} onClick={() => openUrl(url)}>
            <WatchButton target={{ kind: 'build', repo, id: String(build.id) }} isRunning={state === 'running'} />
            {state === 'failed' && (
                <Button icon="play" variant="more" title={t.project.newSessionWithThisError} onClick={() => void start('claude', projectOf(getState().data.projects, repo)?.path, fixText(build))}>
                    {t.project.fix}
                </Button>
            )}
        </Row>
    );
}

export function DeployRow({ deploy, hasRepo = true }: { deploy: GitHubDeploy; hasRepo?: boolean }) {
    const { repo, kind, name, state, at, url } = deploy;
    const label = kind === 'release' ? t.project.version(name) : name;
    const note = state === 'running' ? t.project.deploying(duration(Date.now() - at) || t.project.aMoment) : state === 'failed' ? `${t.lib.failed} ${when(at)}` : `${kind === 'release' ? t.project.released : t.project.deployed} ${when(at)}`;
    return (
        <Row mark={<Dot state={state} />} title={hasRepo ? `${shortRepo(repo)}: ${label}` : label} note={note} onClick={() => openUrl(url)}>
            {kind === 'deploy' && <WatchButton target={{ kind, repo, id: name }} isRunning={state === 'running'} />}
        </Row>
    );
}
