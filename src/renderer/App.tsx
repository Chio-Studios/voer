import { useCallback, useEffect, useRef, useState } from 'react';
import { PRODUCT } from '../shared/product.ts';
import { closeGitHub, goBack } from './lib/actions.ts';
import { hearApp } from './lib/app-sounds.ts';
import { api } from './lib/api.ts';
import { seenSessions } from './lib/seen.ts';
import { getState, useStore, type View } from './lib/store.ts';
import { isPlace } from './lib/trail.ts';
import { Gallery } from './widgets/Gallery.tsx';
import { HandLayer } from './hands/HandLayer.tsx';
import { MasterDrawer } from './master/MasterDrawer.tsx';
import { PadDrawer } from './pads/PadDrawer.tsx';
import { SettingsModal } from './settings/SettingsModal.tsx';
import { MapView } from './map/MapView.tsx';
import { Finder } from './views/Finder.tsx';
import { GitHubDrawer } from './github/GitHubDrawer.tsx';
import { IssueModal } from './github/IssueModal.tsx';
import { Menu } from './views/Menu.tsx';
import { NewWindow } from './views/NewWindow.tsx';
import { Notice } from './views/Notice.tsx';
import { NoteView } from './views/NoteView.tsx';
import { ProjectView } from './project/ProjectView.tsx';
import { DocView } from './views/DocView.tsx';
import { FilesModal } from './files/FilesModal.tsx';
import { RemoteView } from './views/RemoteView.tsx';
import { SessionView } from './views/SessionView.tsx';
import { TaskView } from './views/TaskView.tsx';
import { Intro, onReplayIntro, wantsIntro } from './intro/Intro.tsx';
import { TopBar } from './views/TopBar.tsx';
import { HandOver } from './handover/HandOver.tsx';
import { DayReviewModal } from './day/DayReviewModal.tsx';
import { useEvening } from './day/evening.ts';
import { AwayModal } from './away/AwayModal.tsx';
import { useAway } from './away/useAway.ts';
import { useMorning } from './overview/morning.ts';
import { PushModal } from './push/PushModal.tsx';
import { ServerModal } from './workplace/ServerModal.tsx';
import { useWorkplaces } from './workplace/workplace.ts';
import { TeamModal } from './team/TeamModal.tsx';
import { ApprovalModal } from './overview/ApprovalModal.tsx';
import { Overview } from './overview/Overview.tsx';
import { useAppearance } from './workspace/useAppearance.ts';
import { useCenteredWindowButtons } from './workspace/useBars.ts';
import { useReturnFocus } from './workspace/useReturnFocus.ts';
import { useWindowTitle } from './workspace/useWindowTitle.ts';

const KEEP_ALIVE = 3;
const isSession = (view: View | null): view is View => view !== null && !isPlace(view);

/** The last workplaces stay in the background so that preview and comments are not gone when switching. */
function useRecentViews(view: View | null, beside: View | null): View[] {
    const previews = useStore((state) => state.data.previews);
    const terminals = useStore((state) => state.data.terminals);
    const recent = useRef<View[]>([]);
    if (isSession(beside)) recent.current = [beside, ...recent.current.filter((entry) => entry.id !== beside.id)];
    if (isSession(view)) recent.current = [view, ...recent.current.filter((entry) => entry.id !== view.id)].slice(0, KEEP_ALIVE);
    // If Claude uses its preview in the background, it has to be loaded for that.
    const used = previews.flatMap(({ terminalId: id }): View[] => (recent.current.some((entry) => entry.id === id) || !terminals.some((entry) => entry.id === id && entry.role !== 'master') ? [] : [{ kind: 'terminal', id }]));
    return [...recent.current, ...used].sort((a, b) => a.id.localeCompare(b.id));
}

/** Projects, notes, documents and tasks fill the window, just like sessions. */
function PlaceLayer({ view, half }: { view: View; half: 'left' | 'right' | undefined }) {
    const isBeside = half === 'right';
    return (
        <div className="layer" data-half={half} data-flows={half || view.kind === 'remote' ? undefined : true}>
            {view.kind === 'project' && <ProjectView key={view.id} path={view.id} isBeside={isBeside} />}
            {view.kind === 'note' && <NoteView id={view.id} isBeside={isBeside} />}
            {view.kind === 'doc' && <DocView key={view.id} path={view.id} isBeside={isBeside} />}
            {view.kind === 'remote' && <RemoteView key={view.id} id={view.id} isBeside={isBeside} />}
            {view.kind === 'task' && <TaskView key={view.id} id={view.id} isBeside={isBeside} />}
        </div>
    );
}

export function App() {
    const view = useStore((state) => state.view);
    const overlay = useStore((state) => state.overlay);
    const arePadsOpen = useStore((state) => state.arePadsOpen);
    const isMasterOpen = useStore((state) => state.isMasterOpen);
    const isGitHubOpen = useStore((state) => state.isGitHubOpen);
    const gitHubFilter = useStore((state) => state.gitHubFilter);
    const menu = useStore((state) => state.menu);
    const handover = useStore((state) => state.handover);
    const beside = useStore((state) => (state.view ? state.beside : null));
    const previews = useStore((state) => state.data.previews);
    const recent = useRecentViews(view, beside);
    const seen = useStore((state) => seenSessions(state).join(' '));

    useAppearance();
    useCenteredWindowButtons();
    const [isIntro, setIntro] = useState(wantsIntro);
    const endIntro = useCallback(() => setIntro(false), []);
    useEffect(() => onReplayIntro(() => setIntro(true)), []);
    useMorning(!isIntro);
    useEvening();
    useAway();
    useWorkplaces();
    useReturnFocus();
    useWindowTitle(PRODUCT, view);
    useEffect(hearApp, []);
    useEffect(() => {
        if (view && (view.kind === 'project' || isSession(view))) void api.request('follow', view);
    }, [view]);

    const remotes = [view, beside].flatMap((entry) => (entry?.kind === 'remote' ? [entry.id] : [])).join(' ');
    useEffect(() => {
        void api.request('watchRemote', remotes ? remotes.split(' ') : []);
    }, [remotes]);

    useEffect(() => {
        void api.request('viewSessions', seen ? seen.split(' ') : []);
    }, [seen]);

    useEffect(() => {
        const leave = () => {
            const { view: current, overlay: open } = getState();
            if (getState().handover) return;
            if (!open && !getState().menu && getState().isGitHubOpen) return closeGitHub();
            // In a Claude window Esc belongs to Claude Code, it interrupts the work there.
            if (!open && current && isPlace(current) && !getState().menu) goBack();
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !(event.target instanceof HTMLTextAreaElement)) leave();
        };
        const stop = api.on('shortcut', (key) => key === 'Escape' && leave());
        addEventListener('keydown', onKey);
        return () => {
            stop();
            removeEventListener('keydown', onKey);
        };
    }, []);

    return (
        <>
            <TopBar />
            <div className="stage">
            {isMasterOpen && <MasterDrawer />}
            <main>
                <MapView />
                {recent.map((entry) => (
                    <div key={entry.id} className="layer" data-used={previews.some((used) => used.terminalId === entry.id) || undefined} data-half={beside ? (entry.id === beside.id ? 'right' : 'left') : undefined} hidden={entry.id !== view?.id && entry.id !== beside?.id}>
                        <SessionView view={entry} isActive={entry.id === view?.id || entry.id === beside?.id} isBeside={entry.id === beside?.id} />
                    </div>
                ))}
                {view && !isSession(view) && <PlaceLayer view={view} half={beside ? 'left' : undefined} />}
                {beside && !isSession(beside) && <PlaceLayer view={beside} half="right" />}
                {isGitHubOpen && <GitHubDrawer key={gitHubFilter} />}
            </main>
            {arePadsOpen && <PadDrawer />}
            </div>
            {(overlay === 'finder' || overlay === 'beside') && <Finder key={overlay} isBeside={overlay === 'beside'} />}
            {overlay === 'new' && <NewWindow />}
            {overlay === 'settings' && <SettingsModal />}
            {overlay === 'widgets' && <Gallery />}
            {overlay === 'overview' && <Overview />}
            {overlay === 'day' && <DayReviewModal />}
            {overlay === 'issue' && <IssueModal />}
            {overlay === 'approvals' && <ApprovalModal />}
            {overlay === 'away' && <AwayModal />}
            {overlay === 'push' && <PushModal />}
            {overlay === 'servers' && <ServerModal />}
            {overlay === 'team' && <TeamModal />}
            {overlay === 'files' && <FilesModal />}
            {handover && <HandOver handover={handover} />}
            <Notice />
            <HandLayer />
            {menu && <Menu menu={menu} />}
            {isIntro && <Intro onEnd={endIntro} />}
        </>
    );
}
