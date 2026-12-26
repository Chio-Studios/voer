import { useMemo } from 'react';
import type { GitHubPull } from '../../shared/github.ts';
import type { OpenTerminal, Project, SessionDetail, SessionSummary } from '../../shared/types.ts';
import { PromptChip } from '../handover/PromptChip.tsx';
import { RelayBar, RelayButton } from '../relay/RelayBar.tsx';
import { attempt, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count } from '../lib/format.ts';
import { pullNote } from '../lib/github-text.ts';
import { useStore } from '../lib/store.ts';
import { openUrl, pullOf, pullRequestText } from '../lib/tasks.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { PromptList } from '../widgets/Prompts.tsx';
import { BackgroundShells } from './BackgroundShells.tsx';
import { ClaudeValues } from './ClaudeValues.tsx';
import { Popover } from '../ui/Popover.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** The PR for the branch: state of the checks, and the short way to put Claude on it. */
function PullChip({ pull, claude }: { pull: GitHubPull; claude: string | undefined }) {
    const needsWork = pull.checks === 'failed' || pull.openThreads > 0 || pull.review === 'changes';
    return (
        <Popover icon="pull" label={`PR #${pull.number}${pull.checks === 'failed' ? t.panels.checksRed : pull.openThreads > 0 ? ` ${count(pull.openThreads, t.panels.comment, t.panels.comments)}` : ''}`} isAlert={needsWork} isMiddle>
            <div className="widget-form">
                <b>{pull.title}</b>
                <span className="faint">{pullNote(pull)}</span>
                <div className="chips">
                    {claude && (
                        <Button icon="send" variant="primary" onClick={() => void attempt(() => api.request('insertText', claude, pullRequestText(pull))).then(() => focusTerminal(claude))}>
                            {t.panels.giveToClaude}
                        </Button>
                    )}
                    <Button icon="browser" onClick={() => openUrl(pull.url)}>
                        {t.panels.openInBrowser}
                    </Button>
                </div>
            </div>
        </Popover>
    );
}

function Repo({ project }: { project: Project }) {
    return (
        <Button title={project.path} onClick={() => showView({ kind: 'project', id: project.path })}>
            <b>{project.name}</b> <em>{project.branch}</em>
            {project.changed > 0 && <span className="changed" title={count(project.changed, t.panels.changedFile, t.panels.changedFiles)}>●{project.changed}</span>}
            {project.ahead > 0 && <span className="ahead" title={t.panels.notPushed(count(project.ahead, t.panels.commit, t.panels.commits))}>↑{project.ahead}</span>}
            {project.behind > 0 && <span className="behind" title={t.panels.missingHere(count(project.behind, t.panels.commit, t.panels.commits))}>↓{project.behind}</span>}
        </Button>
    );
}

/** All projects in one button, the numbers added up. */
function RepoSum({ projects }: { projects: Project[] }) {
    const sum = (key: 'changed' | 'ahead' | 'behind') => projects.reduce((total, project) => total + project[key], 0);
    return (
        <>
            <b>{projects[0]?.name}</b>
            {projects.length > 1 && <span>+{projects.length - 1}</span>}
            {sum('changed') > 0 && <span className="changed">●{sum('changed')}</span>}
            {sum('ahead') > 0 && <span className="ahead">↑{sum('ahead')}</span>}
            {sum('behind') > 0 && <span className="behind">↓{sum('behind')}</span>}
        </>
    );
}

/** Turns the images below the terminal on and off for all sessions. */
function ShotToggle({ amount }: { amount: number }) {
    const isOn = useStore((state) => state.data.settings.showShots);
    return (
        <Button icon="picture" aria-pressed={isOn} title={isOn ? t.panels.hideImagesAppliesToAll : t.panels.showImagesAppliesToAll} onClick={() => void attempt(() => api.request('saveSettings', { showShots: !isOn }))}>
            {count(amount, t.panels.image, t.panels.images)}
        </Button>
    );
}

interface ClaudeBarProps {
    terminal: OpenTerminal | undefined;
    session: SessionSummary | undefined;
    detail: SessionDetail | null;
    repos: string[];
    onOpenPort: (port: number) => void;
}

/** Sits at the bottom of the Claude window: context in the middle, above it everything that only concerns this session. */
export function ClaudeBar({ terminal, session, detail, repos, onOpenPort }: ClaudeBarProps) {
    const projects = useStore((state) => state.data.projects);
    const github = useStore((state) => state.data.github);
    const status = useStore((state) => state.data.statuses.find((entry) => entry.sessionId === session?.id));
    const pull = useMemo(() => pullOf({ projects, github }, repos), [projects, github, repos]);
    const own = repos.flatMap((path) => projects.find((project) => project.path === path) ?? []);
    const claude = terminal?.kind === 'claude' && terminal.running ? terminal.id : undefined;
    const shots = terminal ? (detail?.shots.length ?? 0) : 0;
    const insert = (text: string) => {
        if (!claude) return;
        void attempt(() => api.request('insertText', claude, text)).then(() => focusTerminal(claude));
    };
    return (
        <footer className="claude-bar" aria-label={t.panels.statusOfThisSession}>
            <RelayBar terminal={terminal} />
            <div className="claude-tools">
                {own.length > 0 && (
                    <Popover icon="folder" title={t.panels.projectsOfThisSession} isSmall label={<RepoSum projects={own} />}>
                        <div className="fold-list">
                            {own.map((project) => (
                                <Repo key={project.path} project={project} />
                            ))}
                        </div>
                    </Popover>
                )}
                {pull && <PullChip pull={pull} claude={claude} />}
                <BackgroundShells sessionId={session?.id} onOpenPort={onOpenPort} />
                {session && detail && <PromptChip sessionId={session.id} messages={detail.messages} />}
                <RelayButton terminal={terminal} />
                {shots > 0 && <ShotToggle amount={shots} />}
                {claude && (
                    <Popover icon="note" label={t.panels.templates} isMiddle>
                        <PromptList onPick={insert} />
                    </Popover>
                )}
            </div>
            {status && <ClaudeValues status={status} />}
            {!status && claude && <p className="faint">{t.panels.contextAndLimitsAppearAfter}</p>}
            {!status && session?.external && <p className="faint">{t.panels.runningInAnotherTerminalContext}</p>}
        </footer>
    );
}
