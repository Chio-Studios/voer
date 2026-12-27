import { attempt, closeTerminal, resumeSession, showBeside, showView, start } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { editorName } from '../lib/editor.ts';
import { getState, setState, type MenuItem, type View } from '../lib/store.ts';
import { openUrl, taskMenu } from '../lib/tasks.ts';
import { resumeTitle } from '../workplace/places.ts';
import { resumeWorkplace } from '../workplace/workplace.ts';
import type { MapNode } from '../map/graph.ts';
import { t } from '../../texts/index.ts';

const openItems = (view: View): MenuItem[] => [
    { label: t.panels.open, run: () => showView(view) },
    ...(getState().view ? [{ label: t.panels.openBeside, run: () => showBeside(view) }] : []),
];

function projectItems(path: string): MenuItem[] {
    const project = getState().data.projects.find((entry) => entry.path === path);
    const { workplaces, data } = getState();
    const last = resumeTitle(workplaces[path], data.sessions);
    return [
        ...(last ? [{ label: t.panels.carryOn, run: () => void resumeWorkplace(path) }] : []),
        { label: t.panels.claudeForThisProject, run: () => void start('claude', path) },
        { label: t.panels.terminal, run: () => void start('shell', path) },
        { label: t.panels.openIn2(editorName(getState().data.editors, getState().data.settings.editor)), run: () => void attempt(() => api.request('openInEditor', path)) },
        ...(project?.github ? [{ label: t.panels.openOnGithub, run: () => openUrl(`https://github.com/${project.github}`) }] : []),
    ];
}

function windowItems(view: View): MenuItem[] {
    const { sessions, terminals } = getState().data;
    const terminal = view.kind === 'terminal' ? terminals.find((entry) => entry.id === view.id) : undefined;
    const session = sessions.find((entry) => entry.id === (terminal?.sessionId ?? view.id));
    return [
        ...openItems(view),
        ...(session && !terminal && !session.external ? [{ label: t.panels.resume, run: () => void resumeSession(session.id) }] : []),
        ...(terminal && session?.state !== 'busy' && session?.state !== 'asks' ? [{ label: t.panels.close, run: () => void closeTerminal(terminal.id) }] : []),
    ];
}

export function openWindowMenu(view: View, title: string, project: string | undefined, x: number, y: number): void {
    setState({ menu: { x, y, title, items: windowItems(view), ...(project ? { colorFor: project } : {}) } });
}

/** Right-click on a card. */
export function openNodeMenu(node: MapNode, x: number, y: number): void {
    const { view, content, task } = node;
    if (task) return setState({ menu: { x, y, title: `#${task.number} ${task.title}`, items: [...(view ? openItems(view) : []), ...taskMenu(task)], ...(node.project ? { colorFor: node.project } : {}) } });
    if (!view) return;
    if (node.kind === 'session' && !node.remote) return openWindowMenu(view, content.title, node.project, x, y);
    setState({ menu: { x, y, title: content.title, items: node.kind === 'project' ? [...openItems(view), ...projectItems(node.id)] : openItems(view), ...(node.kind === 'project' ? { colorFor: node.id } : {}) } });
}
