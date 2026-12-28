import { useMemo, useState } from 'react';
import type { ProjectDisk } from '../../shared/project.ts';
import type { Project } from '../../shared/types.ts';
import { attempt, showView, start } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { BUILD_COLORS, BUILD_TEXT, buildState } from '../lib/builds.ts';
import { projectColor } from '../lib/colors.ts';
import { useEditorName } from '../lib/editor.ts';
import { count, gigabytes, shortPath, when } from '../lib/format.ts';
import { setState, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { BackButton } from '../panels/BackButton.tsx';
import { DiffPanel } from '../panels/DiffPanel.tsx';
import { PreviewPanel } from '../panels/PreviewPanel.tsx';
import { openPush } from '../push/PushModal.tsx';
import { ViewTools } from '../panels/ViewTools.tsx';
import { Button } from '../ui/Button.tsx';
import { Toggles } from '../ui/Choice.tsx';
import { Columns } from '../workspace/Columns.tsx';
import { resumeTitle } from '../workplace/places.ts';
import { resumeWorkplace } from '../workplace/workplace.ts';
import { BranchesIsland } from './BranchesIsland.tsx';
import { DocsIsland } from './DocsIsland.tsx';
import { isUnsaved, liveNow } from './facts.ts';
import { FoldersIsland } from './FoldersIsland.tsx';
import { RunningIsland } from './RunningIsland.tsx';
import { BuildsIsland, CommitsIsland, GitHubIsland, SessionsIsland } from './SideIslands.tsx';
import { useFolderSizes, useProjectDisk } from './useProjectDisk.ts';
import { t } from '../../texts/index.ts';

const NO_PORTS: number[] = [];

interface HeadProps {
    project: Project;
    main: Project;
    disk: ProjectDisk | undefined;
    size: number;
    isBeside: boolean;
    hasDiff: boolean;
    onDiff: () => void;
}

function Facts({ project, main, disk, size }: Pick<HeadProps, 'project' | 'main' | 'disk' | 'size'>) {
    const approvals = useStore((state) => state.data.approvals.filter((entry) => entry.state === 'open' && (entry.project === main.path || entry.project === project.path)).length);
    const builds = useStore((state) => state.data.builds);
    const deploys = useStore((state) => state.data.github.deploys);
    const build = main.github ? buildState(builds, main.github, Date.now()) : undefined;
    const live = liveNow(deploys, main.github);
    const unsaved = disk?.branches.filter(isUnsaved).length ?? main.branches?.unsaved ?? 0;
    const open = [project.changed > 0 && t.project.changed(project.changed), unsaved > 0 && count(unsaved, t.project.branch2, t.project.branches2)].filter(Boolean).join(', ');
    return (
        <dl className="project-facts">
            <div>
                <dt>{t.project.branch}</dt>
                <dd title={project.branch}>{project.branch}</dd>
            </div>
            <div>
                <dt>{t.project.notSaved}</dt>
                <dd className={open ? 'tone-open' : 'tone-done'}>
                    {unsaved > 0 ? (
                        <Button variant="link" className="tone-open" title={t.project.saveToGithub} onClick={() => openPush(main.path)}>
                            {open}
                        </Button>
                    ) : (
                        open || t.project.nothing
                    )}
                </dd>
            </div>
            {build && (
                <div>
                    <dt>{t.project.build}</dt>
                    <dd style={{ color: BUILD_COLORS[build] }}>{BUILD_TEXT[build]}</dd>
                </div>
            )}
            {live && (
                <div>
                    <dt>{t.project.live}</dt>
                    <dd title={when(live.at)}>{live.name}</dd>
                </div>
            )}
            {approvals > 0 && (
                <div>
                    <dt>{t.project.waitingForYou}</dt>
                    <dd>
                        <Button variant="link" className="tone-alert" onClick={() => setState({ overlay: 'approvals' })}>
                            {count(approvals, t.project.approval, t.project.approvals)}
                        </Button>
                    </dd>
                </div>
            )}
            <div>
                <dt>{t.project.onDisk}</dt>
                <dd>{size > 0 ? gigabytes(size) : t.project.counting}</dd>
            </div>
        </dl>
    );
}

function ColorButton({ project }: { project: Project }) {
    const color = useStore((state) => projectColor(state.data, project.path));
    return (
        <Button
            className="project-color"
            aria-haspopup="menu"
            title={t.panels.projectColor}
            onClick={(event) => {
                const { left, bottom } = event.currentTarget.getBoundingClientRect();
                setState({ menu: { x: left, y: bottom + 4, title: t.panels.projectColor, items: [], colorFor: project.path } });
            }}
        >
            <i className="dot" style={{ background: color ?? 'var(--fg3)' }} />
            {t.panels.color}
        </Button>
    );
}

function Head({ project, main, disk, size, isBeside, hasDiff, onDiff }: HeadProps) {
    const home = useStore((state) => state.data.home);
    const editor = useEditorName();
    const last = useStore((state) => resumeTitle(state.workplaces[project.path], state.data.sessions));
    const openMore = (x: number, y: number) =>
        setState({
            menu: {
                x,
                y,
                title: project.name,
                items: [
                    { label: t.project.terminal, run: () => void start('shell', project.path) },
                    { label: t.project.openIn(editor), run: () => void attempt(() => api.request('openInEditor', project.path)) },
                    ...(main.github ? [{ label: t.project.viewOnGithub, run: () => openUrl(`https://github.com/${main.github}`) }] : []),
                ],
            },
        });
    return (
        <section className="island project-head" aria-label={project.name}>
            <header>
                <BackButton isBeside={isBeside} />
                <h2>{project.name}</h2>
                <ColorButton project={project} />
                <small>{shortPath(project.path, home)}</small>
                {project !== main && (
                    <Button variant="link" onClick={() => showView({ kind: 'project', id: main.path })}>
                        {t.project.toTheMainFolder}
                    </Button>
                )}
                <span className="gap" />
                {last && (
                    <Button icon="play" variant="primary" title={t.project.opensWithEverything(last)} onClick={() => void resumeWorkplace(project.path)}>
                        {t.project.carryOn}
                    </Button>
                )}
                <Button icon="play" variant={last ? undefined : 'primary'} onClick={() => void start('claude', project.path)}>
                    {t.project.startClaude}
                </Button>
                <Toggles options={[{ key: 'diff', label: t.project.diff, icon: 'diff', isOn: hasDiff }]} onToggle={onDiff} />
                <Button
                    aria-label={t.project.more}
                    title={t.project.terminalEditorAndGithub}
                    onClick={(event) => {
                        const { left, bottom } = event.currentTarget.getBoundingClientRect();
                        openMore(left, bottom + 4);
                    }}
                >
                    ⋯
                </Button>
                <ViewTools isBeside={isBeside} />
            </header>
            <Facts project={project} main={main} disk={disk} size={size} />
        </section>
    );
}

export function ProjectView({ path, isBeside = false }: { path: string; isBeside?: boolean }) {
    const projects = useStore((state) => state.data.projects);
    const project = projects.find((entry) => entry.path === path);
    const main = projects.find((entry) => entry.path === (project?.worktreeOf ?? path)) ?? project;
    const mainPath = main?.path ?? path;
    const { disk, reload } = useProjectDisk(path, mainPath);
    const places = useMemo(() => [mainPath, ...projects.filter((entry) => entry.worktreeOf === mainPath).map((entry) => entry.path)], [projects, mainPath]);
    const sizes = useFolderSizes(places);
    const repos = useMemo(() => [path], [path]);
    const [isDiffOpen, setDiff] = useState(false);
    const [commit, setCommit] = useState<string>();
    const hasDiff = isDiffOpen || commit !== undefined;
    const showDiff = (isOpen: boolean) => {
        setDiff(isOpen);
        setCommit(undefined);
    };
    const [wanted, setWanted] = useState<{ url: string; at: number }>();
    if (!project || !main) return null;
    const sum = places.every((place) => sizes[place] !== undefined) ? places.reduce((total, place) => total + (sizes[place] ?? 0), 0) : 0;
    const islands = (
        <div className="project-islands scroll">
            <Head project={project} main={main} disk={disk} size={sum} isBeside={isBeside} hasDiff={hasDiff} onDiff={() => showDiff(!hasDiff)} />
            <div className="project-columns">
                <div>
                    <SessionsIsland places={places} />
                    <RunningIsland path={path} places={places} onPreview={(url) => setWanted({ url, at: Date.now() })} />
                    <GitHubIsland repo={main.github} />
                    <DocsIsland project={main} docs={disk?.docs ?? []} />
                </div>
                <div>
                    <FoldersIsland path={path} main={main} disk={disk} sizes={sizes} isBeside={isBeside} onChanged={reload} />
                    <BranchesIsland branches={disk?.branches ?? []} onPush={() => openPush(mainPath)} />
                    <CommitsIsland commits={disk?.commits ?? []} onShow={setCommit} />
                    <BuildsIsland repo={main.github} />
                </div>
            </div>
        </div>
    );
    return (
        <div className="view">
            <Columns
                name="project"
                columns={[
                    { key: 'summary', weight: 42, min: 420, content: islands },
                    ...(hasDiff ? [{ key: 'diff', weight: 30, min: 340, content: <DiffPanel repos={repos} commit={commit} isActive onClose={() => showDiff(false)} /> }] : []),
                    ...(wanted ? [{ key: 'preview', weight: 34, min: 320, content: <PreviewPanel repos={places} home={path} ports={NO_PORTS} wanted={wanted} onClose={() => setWanted(undefined)} /> }] : []),
                ]}
            />
        </div>
    );
}
