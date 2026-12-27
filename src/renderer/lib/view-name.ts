import { lastPart } from '../../shared/paths.ts';
import type { Snapshot, View } from '../../shared/types.ts';

/** What a view is called; empty if it no longer exists. */
export function viewName({ kind, id }: View, { projects, notes, github, terminals, sessions, remotes }: Snapshot): string {
    if (kind === 'project') return projects.find((project) => project.path === id)?.name ?? '';
    if (kind === 'note') return notes.find((note) => note.id === id)?.title ?? '';
    if (kind === 'remote') return remotes.find((session) => session.key === id)?.title ?? '';
    if (kind === 'doc') return lastPart(id);
    if (kind === 'task') {
        const task = [...github.pulls, ...github.issues].find((entry) => entry.url === id);
        return task ? `#${task.number} ${task.title}` : '';
    }
    const terminal = kind === 'terminal' ? terminals.find((entry) => entry.id === id) : undefined;
    const sessionId = kind === 'session' ? id : terminal?.sessionId;
    return sessions.find((session) => session.id === sessionId)?.title ?? terminal?.title ?? '';
}
