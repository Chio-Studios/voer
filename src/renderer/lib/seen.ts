import type { AppState } from './store.ts';

type Data = Pick<AppState['data'], 'sessions' | 'terminals'>;

/** The session behind the large view. */
export function sessionOf({ view, data }: Pick<AppState, 'view'> & { data: Pick<Data, 'terminals'> }): string | undefined {
    if (view?.kind === 'session') return view.id;
    if (view?.kind === 'terminal') return data.terminals.find((terminal) => terminal.id === view.id)?.sessionId;
    return undefined;
}

/** Sessions someone has in front of them: up to two large ones and the master, as long as its drawer is open. */
export function seenSessions({ view, beside, isMasterOpen, data }: Pick<AppState, 'view' | 'beside' | 'isMasterOpen'> & { data: Data }): string[] {
    const large = [view, view && beside].flatMap((entry) => sessionOf({ view: entry, data }) ?? []);
    const master = isMasterOpen && data.terminals.find((terminal) => terminal.role === 'master')?.sessionId;
    return master ? [...large, master] : large;
}
