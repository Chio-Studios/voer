import { useSyncExternalStore } from 'react';
import { GERMAN, type Speech } from '../../shared/speech.ts';
import { setSpeech } from '../../texts/index.ts';
import type { SessionDetail, Snapshot, View } from '../../shared/types.ts';
import type { WidgetEntry } from '../../shared/widgets.ts';
import type { Workplace } from '../workplace/places.ts';
import { api, errorText } from './api.ts';
import { t } from '../../texts/index.ts';
import { getOptions, setOptions } from '../map/options.ts';

export type { View };

export interface MenuItem {
    label: string;
    run: () => void;
    /** Separates the group above. */
    isNewGroup?: boolean;
    /** Starts a group with this heading. */
    heading?: string;
    /** One of several, or with `isSwitch` on or off by itself. */
    isChecked?: boolean;
    isSwitch?: boolean;
}

export interface MenuState {
    x: number;
    y: number;
    title: string;
    items: MenuItem[];
    /** Project that can be given a color here. */
    colorFor?: string;
}

export interface Handover {
    text: string;
    /** The session it comes from. */
    from: string;
}

export type GitHubTab = 'tasks' | 'builds' | 'roadmap';

export interface AppState {
    data: Snapshot;
    view: View | null;
    /** A second view on the right, of any kind. */
    beside: View | null;
    /** Where one came from to the large view, the latest at the end. */
    trail: View[];
    /** Transcripts read for the sessions that are visible. */
    details: Record<string, SessionDetail>;
    /** Spot from search that the conversation should jump to. */
    find: { sessionId: string; text: string } | null;
    menu: MenuState | null;
    overlay: 'finder' | 'beside' | 'new' | 'settings' | 'cleanup' | 'widgets' | 'overview' | 'day' | 'issue' | 'team' | 'approvals' | 'away' | 'push' | 'servers' | 'files' | null;
    /** Per project, how it was last open. */
    workplaces: Record<string, Workplace>;
    /** Goes up when remembered widths come back. */
    columnsRound: number;
    /** Dev servers asked about when carrying on. */
    serverWish: { project: string; scripts: string[]; isKnown: boolean } | null;
    /** Only this project in the “Push unpushed work” window, empty means all. */
    pushOnly: string;
    /** A prompt currently going to another session. */
    handover: Handover | null;
    /** The widget whose form is open. */
    widgetDraft: WidgetEntry | null;
    /** Claude windows currently showing their terminal. */
    shells: string[];
    /** A report about the break is ready and has not been shown yet. */
    isAwayWaiting: boolean;
    isMasterOpen: boolean;
    arePadsOpen: boolean;
    isGitHubOpen: boolean;
    gitHubTab: GitHubTab;
    /** What is in the search of the drawer. */
    gitHubFilter: string;
    /** Address of the issue or PR whose details are open in the drawer. */
    gitHubTask: string;
    notice: string;
}

const EMPTY: Snapshot = { sessions: [], remotes: [], operators: [], waitingFiles: 0, orders: [], terminals: [], projects: [], services: [], notes: [], shells: [], pages: [], previews: [], statuses: [], github: { login: '', own: [], pulls: [], issues: [], boards: [], deploys: [], updatedAt: 0, warnings: [], error: '' }, freshIssues: [], builds: [], buildsAt: 0, projectsAt: 0, problems: [], claudeVersion: '', commands: [], approvals: [], watches: [], relays: [], simulators: [], system: null, settings: { theme: 'oblivion', fewColors: false, appIcon: 'mask', sound: true, workspace: '', projectRoots: [], knowledgeRoots: [], hiddenFolders: [], claudeArgs: [], ownStatusLine: false, showShots: true, issueAlerts: true, updateCheck: true, trustedRepos: [], closesIssues: [], keepIssuesOpen: [], dayFolder: '', dayReviewAt: '', relayText: '', relayAuto: false, awayMinutes: 20, pushRules: {}, projectColors: {}, templates: [], stations: [], widgets: [], isSetUp: true, ownerName: '', editor: '', mailCommand: '', masterRemote: true, masterTitle: 'Workspace Master', masterAutostart: true, staysInProject: true, separateLogins: true, bars: 'auto', textScale: 1, terminalSize: 13, panels: { steps: true, diff: true, preview: true }, detached: [], language: 'auto' }, speech: GERMAN, home: '', editors: [], ready: false };

let state: AppState = { data: EMPTY, view: null, beside: null, trail: [], details: {}, find: null, menu: null, shells: [], isAwayWaiting: false, isMasterOpen: false, arePadsOpen: false, isGitHubOpen: false, gitHubTab: 'tasks', gitHubFilter: '', gitHubTask: '', overlay: null, workplaces: {}, columnsRound: 0, serverWish: null, pushOnly: '', handover: null, widgetDraft: null, notice: '' };
const listeners = new Set<() => void>();

export const getState = () => state;

export function setState(patch: Partial<AppState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useStore<T>(select: (state: AppState) => T): T {
    return useSyncExternalStore(subscribe, () => select(state));
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export function notice(text: string): void {
    clearTimeout(noticeTimer);
    setState({ notice: text });
    noticeTimer = setTimeout(() => setState({ notice: '' }), 6000);
}

const MAX_DETAILS = 4;

export function keepDetail(detail: SessionDetail): void {
    const { [detail.id]: _old, ...others } = state.details;
    setState({ details: Object.fromEntries([...Object.entries(others).slice(1 - MAX_DETAILS), [detail.id, detail]]) });
}

/** Sets the language. Has to happen before drawing, otherwise the old text is still there. */
export function listenFor(speech: Speech): void {
    setSpeech(speech);
    document.documentElement.lang = speech.language;
    setState({ data: { ...state.data, speech } });
}

export async function connect(): Promise<void> {
    api.on('snapshot', (part) => {
        if (part.speech) listenFor(part.speech);
        setState({ data: { ...state.data, ...part } });
    });
    api.on('detail', keepDetail);
    api.on('warning', notice);
    api.on('openGitHub', () => {
        // The notification is about new issues, they must not be filtered out.
        if (getOptions().taskFilter === 'pull') setOptions({ taskFilter: 'all' });
        setState({ isGitHubOpen: true, gitHubTab: 'tasks', gitHubFilter: '', gitHubTask: '', overlay: null });
    });
    api.on('page', (page) => {
        if (state.view?.id !== page.terminalId) notice(t.lib.claudeIsShowing(page.title));
    });
    addEventListener('error', (event) => void api.request('reportViewError', event.message));
    addEventListener('unhandledrejection', (event) => void api.request('reportViewError', errorText(event.reason)));
    const data = await api.request('snapshot');
    listenFor(data.speech);
    setState({ data });
}
