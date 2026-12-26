import { ownRepos } from '../../shared/scope.ts';
import { isLocalPage } from '../../shared/local-page.ts';
import { udidOf } from '../../shared/simulator.ts';
import type { DetachableKind, PanelKind, Project, SessionSummary, Snapshot, View } from '../../shared/types.ts';
import type { PreviewPlace } from '../lib/preview-memory.ts';

/** A view that can be found again even after a restart. */
export interface SavedView extends View {
    /** For a Claude window its session, because the window itself may be closed by now. */
    sessionId?: string;
}

/** How a project was last open. */
export interface Workplace {
    main: SavedView;
    beside?: SavedView;
    /** The terminal was visible in the Claude window. */
    isShell: boolean;
    panels: Record<PanelKind, boolean>;
    /** Widths of the columns per layout. */
    widths: Record<string, string>;
    side?: DetachableKind;
    /** Page or simulator in the preview. */
    url: string;
    simulators: string[];
    /** A dev server from the project was running. */
    hadServer: boolean;
    /** The commands for it, as far as the app started them itself. */
    scripts: string[];
}

type PlaceData = Pick<Snapshot, 'sessions' | 'terminals' | 'services' | 'settings'>;

interface Screen {
    data: PlaceData;
    view: View | null;
    beside: View | null;
    shells: string[];
    preview: PreviewPlace;
    widths: Record<string, string>;
}

const saveView = (view: View, { terminals }: PlaceData): SavedView => {
    const sessionId = view.kind === 'terminal' ? terminals.find((entry) => entry.id === view.id)?.sessionId : view.kind === 'session' ? view.id : undefined;
    return { kind: view.kind, id: view.id, ...(sessionId ? { sessionId } : {}) };
};

/** Foreign pages never open by themselves, shown images no longer exist after a restart. */
const isKeepable = (url: string) => udidOf(url) !== undefined || isLocalPage(url);

/** The workplace on the screen including its project; `undefined` if no session is open. */
export function placeOnScreen({ data, view, beside, shells, preview, widths }: Screen): { project: string; place: Workplace } | undefined {
    const terminal = view?.kind === 'terminal' ? data.terminals.find((entry) => entry.id === view.id) : undefined;
    const session = data.sessions.find((entry) => entry.id === terminal?.sessionId);
    // A fresh window without a conversation should not push out what was really being worked on.
    if (!view || terminal?.kind !== 'claude' || !session || session.messageCount === 0) return undefined;
    const project = terminal.project ?? ownRepos(session.repos, data.settings.workspace)[0];
    if (!project) return undefined;
    const started = data.terminals.filter((entry) => entry.kind === 'shell' && entry.running && entry.project === project).flatMap((entry) => /: (.+)$/.exec(entry.title)?.[1] ?? []);
    return {
        project,
        place: {
            main: saveView(view, data),
            ...(beside ? { beside: saveView(beside, data) } : {}),
            isShell: shells.includes(terminal.id),
            panels: data.settings.panels,
            widths,
            ...(preview.side ? { side: preview.side } : {}),
            url: isKeepable(preview.url) ? preview.url : '',
            simulators: preview.simulators,
            hadServer: data.services.some((service) => service.isDev && service.repo === project),
            scripts: [...new Set(started)],
        },
    };
}

type Found = { view: View } | { resume: string } | undefined;

/** Where a remembered view is today: open, to be resumed or no longer there at all. */
export function findView(saved: SavedView, data: Pick<Snapshot, 'sessions' | 'terminals' | 'projects' | 'notes' | 'github'>): Found {
    const { kind, id, sessionId } = saved;
    const view: View = { kind, id };
    if (kind === 'project') return data.projects.some((project) => project.path === id) ? { view } : undefined;
    if (kind === 'note') return data.notes.some((note) => note.id === id) ? { view } : undefined;
    if (kind === 'task') return [...data.github.issues, ...data.github.pulls].some((task) => task.url === id) ? { view } : undefined;
    // Only the main process knows whether the file still exists, the view then says so itself.
    if (kind === 'doc') return { view };
    const terminal = data.terminals.find((entry) => (kind === 'terminal' && entry.id === id) || (sessionId !== undefined && entry.sessionId === sessionId));
    if (terminal) return { view: { kind: 'terminal', id: terminal.id } };
    const session = data.sessions.find((entry) => entry.id === sessionId);
    if (!session) return undefined;
    return kind === 'session' || session.external ? { view: { kind: 'session', id: session.id } } : { resume: session.id };
}

/** The title of the session it would carry on with; empty if it no longer exists. */
export function resumeTitle(place: Workplace | undefined, sessions: SessionSummary[]): string {
    return sessions.find((session) => session.id === place?.main.sessionId)?.title ?? '';
}

export const resumable = (places: Record<string, Workplace>, sessions: SessionSummary[], projects: Project[]): Set<string> => new Set(projects.map((project) => project.path).filter((path) => resumeTitle(places[path], sessions) !== ''));

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isPlace = (value: unknown): value is Workplace => isObject(value) && isObject(value.main) && typeof value.main.id === 'string' && isObject(value.panels) && isObject(value.widths) && typeof value.url === 'string' && Array.isArray(value.simulators) && Array.isArray(value.scripts);

export function readPlaces(text: string | null): Record<string, Workplace> {
    try {
        const saved: unknown = JSON.parse(text ?? '{}');
        return isObject(saved) ? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, Workplace] => isPlace(entry[1]))) : {};
    } catch {
        return {};
    }
}
