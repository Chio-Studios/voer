import { useMemo } from 'react';
import type { OpenTerminal, SessionSummary, ShownPage, View } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';

export interface Workspace {
    terminal: OpenTerminal | undefined;
    session: SessionSummary | undefined;
    sessionId: string | undefined;
    /** What is being worked on here, the most important first. */
    repos: string[];
    /** The project the window was started for, empty without one. Unlike `repos` it never changes while working. */
    home: string;
    pages: ShownPage[];
    /** Sends text to Claude or only writes it into the input; empty if none is running here. */
    send: { onSend?: (text: string) => Promise<boolean>; onInsert?: (text: string) => Promise<boolean> };
}

/** Everything the parts of a window need, whether they are in the main window or detached. */
export function useWorkspace(view: View | null): Workspace {
    const { terminals, sessions, projects, settings, pages: allPages } = useStore((state) => state.data);
    const terminal = view?.kind === 'terminal' ? terminals.find((entry) => entry.id === view.id) : undefined;
    const sessionId = view?.kind === 'session' ? view.id : terminal?.sessionId;
    const session = sessions.find((entry) => entry.id === sessionId);
    const first = view?.kind === 'project' ? view.id : terminal?.project;
    const worked = session?.repos;
    const cwd = terminal?.cwd;
    const place = cwd ?? session?.cwd;
    const home = first ?? (place && place !== settings.workspace && projects.some((project) => project.path === place) ? place : '');
    const repos = useMemo(() => [...new Set([...(first ? [first] : []), ...(worked ?? (cwd ? [cwd] : []))])], [first, worked, cwd]);
    const pages = useMemo(() => allPages.filter((page) => page.terminalId === view?.id), [allPages, view?.id]);
    const target = terminal?.kind === 'claude' && terminal.running ? terminal.id : undefined;
    const send = useMemo(() => (target ? { onSend: (text: string) => api.request('sendText', target, text), onInsert: (text: string) => api.request('insertText', target, text) } : {}), [target]);
    return { terminal, session, sessionId, repos, home: home === settings.workspace ? '' : home, pages, send };
}
