import { lastPart } from '../../shared/paths.ts';
import { useMemo, useState } from 'react';
import type { ProjectDisk } from '../../shared/project.ts';
import type { Project } from '../../shared/types.ts';
import { attempt, showSession, showView, start } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useEditorName } from '../lib/editor.ts';
import { count, gigabytes } from '../lib/format.ts';
import { notice, setState, useStore } from '../lib/store.ts';
import { STATE_TEXT } from '../lib/tabs.ts';
import { Island } from '../panels/Island.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { sessionIn } from './facts.ts';
import { WorktreeForm } from './WorktreeForm.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

interface FolderRowProps {
    project: Project;
    isMain: boolean;
    keep: string;
    isUnsaved: boolean;
    size: number | undefined;
    isShown: boolean;
    onDropped: () => void;
}

function FolderRow({ project, isMain, keep, isUnsaved, size, isShown, onDropped }: FolderRowProps) {
    const { path, branch, changed, ahead } = project;
    const sessions = useStore((state) => state.data.sessions);
    const terminals = useStore((state) => state.data.terminals);
    const editor = useEditorName();
    const session = useMemo(() => sessionIn(path, sessions, new Map(terminals.flatMap((terminal) => (terminal.sessionId ? [[terminal.sessionId, terminal.project] as const] : [])))), [path, sessions, terminals]);
    const isDone = !isMain && keep === '' && !session;
    const open = !isDone && [changed > 0 && t.project.changed(changed), ahead > 0 && t.project.notPushed(ahead), ahead === 0 && isUnsaved && t.project.onlyOnThisMac2].filter(Boolean).join(', ');
    const drop = async () => {
        const isGone = await attempt(() => api.request('dropWorktree', path).then(() => true));
        if (!isGone) return;
        notice(t.project.worktreeIsGoneItsContent);
        onDropped();
    };
    const menu = (x: number, y: number) =>
        setState({
            menu: {
                x,
                y,
                title: isMain ? t.project.mainFolder : lastPart(path),
                items: [
                    ...(isShown ? [] : [{ label: t.project.viewLarge, run: () => showView({ kind: 'project', id: path }) }]),
                    { label: t.project.startClaude, run: () => void start('claude', path) },
                    { label: t.project.terminal, run: () => void start('shell', path) },
                    { label: t.project.openIn(editor), run: () => void attempt(() => api.request('openInEditor', path)) },
                    { label: t.project.copyPath, run: () => void navigator.clipboard.writeText(path).then(() => notice(t.project.pathCopied)) },
                ],
            },
        });
    return (
        <li>
            {session && !open && !isDone ? <StateSign state={session.state} steps={session.toolCount} /> : <i className="dot" data-tone={open ? 'open' : isDone ? 'done' : undefined} />}
            <b title={path}>{isMain ? t.project.mainFolder : lastPart(path)}</b>
            <small>{size ? gigabytes(size) : ''}</small>
            <span className="row-tools">
                {isDone && <ConfirmButton icon="trash" label={t.project.cleanUp} onConfirm={() => void drop()} />}
                {session ? <Button icon="forward" onClick={() => showSession(session.id)}>{t.project.toTheSession}</Button> : <Button icon="play" onClick={() => void start('claude', path)}>{t.project.startClaude}</Button>}
                <Button
                    aria-label={t.project.more}
                    onClick={(event) => {
                        const { left, bottom } = event.currentTarget.getBoundingClientRect();
                        menu(left, bottom + 4);
                    }}
                >
                    ⋯
                </Button>
            </span>
            <p>
                <code>{branch}</code>
                {open ? <span className="tone-open">{open}</span> : isDone ? <span className="tone-done">{t.project.nothingOfItsOwnYet}</span> : <span>{t.project.nothingOpen}</span>}
                {session && (
                    <span>
                        {t.project.text2}{session.title}{t.project.text} {STATE_TEXT[session.state]}
                    </span>
                )}
            </p>
        </li>
    );
}

/** What is really on disk for the project: main folder and worktrees. */
export function FoldersIsland({ path, main, disk, sizes, isBeside, onChanged }: { path: string; main: Project; disk: ProjectDisk | undefined; sizes: Record<string, number>; isBeside: boolean; onChanged: () => void }) {
    const projects = useStore((state) => state.data.projects);
    const [isAdding, setAdding] = useState(false);
    const folders = [main, ...projects.filter((project) => project.worktreeOf === main.path)];
    const unsaved = new Set(disk?.branches.filter(({ state }) => state === 'local' || state === 'ahead').map(({ name }) => name));
    return (
        <Island title={t.project.foldersOnDisk} fact={folders.length > 1 ? t.project.mainFolderAnd(count(folders.length - 1, t.project.worktree2, t.project.worktrees)) : t.project.onlyTheMainFolder} tools={!isAdding && <Button icon="plus" onClick={() => setAdding(true)}>{t.project.worktree}</Button>}>
            {isAdding && <WorktreeForm project={main.path} github={main.github} branches={disk?.branches ?? []} isBeside={isBeside} onDone={() => setAdding(false)} />}
            <ul className="folder-rows">
                {folders.map((project) => {
                    const known = disk?.folders.find((folder) => folder.path === project.path);
                    return <FolderRow key={project.path} project={project} isMain={project.path === main.path} keep={known?.keep ?? t.project.checking} isUnsaved={unsaved.has(project.branch)} size={sizes[project.path]} isShown={project.path === path} onDropped={onChanged} />;
                })}
            </ul>
        </Island>
    );
}
