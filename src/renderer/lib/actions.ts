import type { OpenTerminal, SessionSummary } from '../../shared/types.ts';
import { remoteKey } from '../../shared/devices.ts';
import { api, errorText } from './api.ts';
import { getState, notice, setState, type AppState, type View } from './store.ts';
import { dropTerminal } from './terminal-registry.ts';
import { nextTrail } from './trail.ts';
import { viewName } from './view-name.ts';
import { t } from '../../texts/index.ts';
import { getOptions, setOptions } from '../map/options.ts';
import { isPinned } from './drawers.ts';

export async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
    try {
        return await work();
    } catch (error) {
        notice(errorText(error));
        return undefined;
    }
}

interface WayOut {
    /** All the way to the overview. */
    leave: () => void;
    /** Only as far as the surroundings. */
    stepOut: () => void;
}

let wayOut: WayOut | undefined;

/** The map says how a window returns to it. */
export function onLeaveWindow(way: WayOut): () => void {
    wayOut = way;
    return () => {
        wayOut = undefined;
    };
}

export const stepOut = () => wayOut?.stepOut();

export function showMap(): void {
    setState({ overlay: null });
    if (wayOut) wayOut.leave();
    else setState({ view: null, beside: null });
}

/** What still exists of it, for example without windows closed in the meantime. */
export const livingTrail = ({ trail, data }: Pick<AppState, 'trail' | 'data'>): View[] => trail.filter((view) => viewName(view, data) !== '');

/** One step back to where one came from, otherwise to the map. */
export function goBack(): void {
    const trail = livingTrail(getState());
    const view = trail.at(-1);
    if (!view) return showMap();
    setState({ view, trail: trail.slice(0, -1), overlay: null });
}

export const closeMaster = () => setState({ isMasterOpen: false });

export const showMaster = () => setState({ isMasterOpen: true, overlay: null });

export const toggleMaster = () => (getState().isMasterOpen ? setState({ isMasterOpen: false, overlay: null }) : showMaster());

const NO_GITHUB = { isGitHubOpen: false, gitHubTask: '' };
export const closeGitHub = () => setState(NO_GITHUB);
/** Pinned it stays beside the view that opens. */
const makeRoom = () => (isPinned('github') ? {} : NO_GITHUB);

export const toggleGitHub = () => (getState().isGitHubOpen ? setState({ ...NO_GITHUB, overlay: null }) : openGitHub());

const isInGitHub = () => document.activeElement?.closest('.github-drawer') != null;
/** Pinned, Esc only belongs to it while someone is using it. */
export const takesGitHubEscape = () => getState().isGitHubOpen && (!isPinned('github') || isInGitHub());

/** First the details, then the drawer. */
export const leaveGitHub = () => (getState().gitHubTask ? setState({ gitHubTask: '' }) : closeGitHub());

export const openGitHub = () => openGitHubFor('');

/** Only the PRs and issues of one project. */
export function openGitHubFor(repo: string): void {
    // The project view leads here to its issues, they must not be filtered out.
    if (repo && getOptions().taskFilter === 'pull') setOptions({ taskFilter: 'all' });
    setState({ isGitHubOpen: true, gitHubTab: 'tasks', gitHubFilter: repo, gitHubTask: '', overlay: null });
}

/** Really everything, also what the filter from last time would hide. */
export function openAllGitHub(): void {
    if (getOptions().taskFilter !== 'all') setOptions({ taskFilter: 'all' });
    openGitHub();
}

/** With the details of one PR or issue. */
export function openGitHubAt(url: string): void {
    if (getOptions().taskFilter !== 'all') setOptions({ taskFilter: 'all' });
    setState({ isGitHubOpen: true, gitHubTab: 'tasks', gitHubFilter: '', gitHubTask: url, overlay: null });
}

export const closePads = () => setState({ arePadsOpen: false });
export const togglePads = () => setState({ arePadsOpen: !getState().arePadsOpen, overlay: null });

/** The master has no place of its own on the map, it always opens as a drawer. */
function isMaster(view: View): boolean {
    const master = getState().data.terminals.find((terminal) => terminal.role === 'master');
    return master !== undefined && (view.id === master.id || view.id === master.sessionId);
}

/** Switches a Claude window between Claude Code and its terminal. */
export async function showShell(claudeId: string, isShell: boolean): Promise<void> {
    if (isShell && !(await attempt(() => api.request('ownTerminal', claudeId)))) return;
    const others = getState().shells.filter((id) => id !== claudeId);
    setState({ shells: isShell ? [...others, claudeId] : others });
}

/** A terminal inside a Claude window is opened through that window. */
function throughOwner(view: View): View {
    const owner = getState().data.terminals.find((terminal) => terminal.id === view.id)?.belongsTo;
    if (!owner) return view;
    void showShell(owner, true);
    return { kind: 'terminal', id: owner };
}

export function showView(wanted: View): void {
    const view = throughOwner(wanted);
    if (isMaster(view)) return showMaster();
    const { beside, view: current, trail } = getState();
    setState({ view, trail: nextTrail(trail, current, view), overlay: null, ...makeRoom(), ...(beside?.id === view.id ? { beside: null } : {}) });
}

/** Puts a view to the right of the open one; if none is open, it opens alone. */
export function showBeside(wanted: View): void {
    const view = throughOwner(wanted);
    const { view: current } = getState();
    if (!current || current.id === view.id || isMaster(view)) return showView(view);
    setState({ beside: view, overlay: null, ...makeRoom() });
}

export function viewOfSession(session: SessionSummary): View {
    return session.terminalId ? { kind: 'terminal', id: session.terminalId } : { kind: 'session', id: session.id };
}

export function showSession(sessionId: string): void {
    const session = getState().data.sessions.find((entry) => entry.id === sessionId);
    if (session) showView(viewOfSession(session));
}

export async function resumeSession(sessionId: string): Promise<void> {
    const terminal = await attempt(() => api.request('openSession', sessionId));
    if (terminal) showView({ kind: 'terminal', id: terminal.id });
}

export async function start(kind: OpenTerminal['kind'], project?: string, draft?: string): Promise<void> {
    const terminal = await attempt(() => api.request('newTerminal', { kind, ...(project ? { project } : {}), ...(draft ? { draft } : {}) }));
    if (terminal) showView({ kind: 'terminal', id: terminal.id });
}

/** If one is already open there, it opens instead of a second one. */
export async function startRemote(deviceId: string, project: string): Promise<void> {
    setState({ overlay: null });
    notice(t.devices.starting);
    const answer = await attempt(() => api.request('startRemote', deviceId, project, ''));
    if (answer?.refusal) notice(t.devices.refusals[answer.refusal]);
    if (answer?.session && (!answer.refusal || answer.refusal === 'open')) showView({ kind: 'remote', id: remoteKey(deviceId, answer.session) });
}

export async function startBeside(project: string): Promise<void> {
    notice(t.lib.creatingWorktree);
    const terminal = await attempt(() => api.request('startBeside', project));
    if (terminal) showView({ kind: 'terminal', id: terminal.id });
}

export async function closeTerminal(id: string): Promise<void> {
    const { view, beside } = getState();
    if (beside?.id === id) setState({ beside: null });
    // If the left one of two is closed, the right one moves up.
    if (view?.id === id && !beside) showMap();
    else if (view?.id === id) setState({ view: beside, beside: null });
    await attempt(() => api.request('closeTerminal', id));
    dropTerminal(id);
    const stillOpen = new Set(getState().data.terminals.map((terminal) => terminal.id));
    setState({ shells: getState().shells.filter((claudeId) => claudeId !== id && stillOpen.has(claudeId)) });
}

/** The same place under another name, so there is no way back to the old one. */
export function replaceView(old: View, next: View): void {
    const { view, beside } = getState();
    const isOld = (entry: View | null) => entry?.kind === old.kind && entry.id === old.id;
    setState({ ...(isOld(view) ? { view: next } : {}), ...(isOld(beside) ? { beside: next } : {}) });
}
