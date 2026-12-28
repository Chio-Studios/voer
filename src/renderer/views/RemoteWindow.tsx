import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { remoteKey, remoteTerminal, type RemoteSession, type SharedWindow, type WindowInfo, type WindowPart } from '../../shared/devices.ts';
import type { DetachableKind, OpenTerminal, PanelKind, Service, SessionDetail, ShownPage } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { ElsewhereContext, remoteSource, WorkSourceContext } from '../lib/work-source.ts';
import { ClaudeValues } from '../panels/ClaudeValues.tsx';
import { DiffPanel } from '../panels/DiffPanel.tsx';
import { PreviewContent } from '../panels/PreviewPanel.tsx';
import { StatusBar } from '../panels/StatusBar.tsx';
import { StepsPanel } from '../panels/StepsPanel.tsx';
import { TerminalPanel } from '../panels/TerminalPanel.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Popover } from '../ui/Popover.tsx';
import { PromptList } from '../widgets/Prompts.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Columns } from '../workspace/Columns.tsx';
import { BOTH, SideStack, STEPS_BESIDE_ONE, STEPS_BESIDE_TWO } from '../workspace/SideStack.tsx';
import type { Workspace } from '../workspace/useWorkspace.ts';
import { useWidth } from '../workspace/useWidth.ts';
import { DeviceSign } from './DeviceSign.tsx';
import { t } from '../../texts/index.ts';

const INFO_EVERY = 3000;
const DELIVERY_ROUNDS = 20;
const DELIVERY_EVERY = 150;
const NOTHING: WindowInfo = { repos: [], services: [], pages: [] };
const NO_PORTS: number[] = [];
const NO_REPOS: string[] = [];
const KINDS: PanelKind[] = ['steps', 'diff', 'preview'];

/** Keeps the old value as long as nothing in it has changed, so that nothing loads again for no reason. */
const same = <T,>(next: T) => (current: T): T => (JSON.stringify(current) === JSON.stringify(next) ? current : next);

/** Repos and context of the window, looked up again and again as long as the device is connected. */
function useWindowInfo(window: string, isAway: boolean): WindowInfo & { isLoaded: boolean } {
    const [isLoaded, setLoaded] = useState(false);
    const [repos, setRepos] = useState(NOTHING.repos);
    const [services, setServices] = useState(NOTHING.services);
    const [pages, setPages] = useState(NOTHING.pages);
    const [status, setStatus] = useState(NOTHING.status);
    useEffect(() => {
        if (isAway) return;
        let isCurrent = true;
        const load = () =>
            void api.request('remoteInfo', window).then(
                (next) => {
                    if (!isCurrent) return;
                    // The context changes all the time while Claude works, the repos rarely.
                    setRepos(same(next.repos));
                    setServices(same(next.services));
                    setPages(same(next.pages));
                    setStatus(next.status);
                    setLoaded(true);
                },
                () => undefined,
            );
        load();
        const timer = setInterval(load, INFO_EVERY);
        return () => {
            isCurrent = false;
            clearInterval(timer);
        };
    }, [window, isAway]);
    return { isLoaded, repos, services, pages, ...(status ? { status } : {}) };
}

interface RemoteWindowProps {
    session: RemoteSession;
    window: SharedWindow;
    detail: SessionDetail | null;
    isBeside: boolean;
    /** Where it runs and how it is doing. */
    state: ReactNode;
}

/** Pages that run over there. Nothing loads before the way to that device is set, `localhost` would be this computer. */
function RemotePreview({ place, home, services, pages, isAway, onClose, ...send }: Pick<WindowInfo, 'services' | 'pages'> & Workspace['send'] & { place: string; home: string; isAway: boolean; onClose: () => void }) {
    const [area, setArea] = useState('');
    useEffect(() => {
        let isCurrent = true;
        void attempt(() => api.request('openRemotePreview', place, home)).then((next) => isCurrent && next && setArea(next));
        return () => {
            isCurrent = false;
        };
    }, [place, home]);
    const shown = useMemo(() => pages.map((page): ShownPage => ({ ...page, terminalId: place })), [pages, place]);
    const there = useMemo(() => services.map((service): Service => ({ ...service, pid: 0, command: '', cwd: service.repo, isDev: true })), [services]);
    if (!area) return null;
    return <PreviewContent key={area} area={area} terminalId={place} repos={home ? [home] : NO_REPOS} home={home} ports={NO_PORTS} pages={shown} onClose={onClose} there={{ area, services: there, isAway }} {...send} />;
}

/** The window of a session on another device, to use like one of this computer. */
export function RemoteWindow({ session, window, detail, isBeside, state }: RemoteWindowProps) {
    const { deviceId, deviceName, folder, title, isAway } = session;
    const panels = useStore((store) => store.data.settings.panels);
    const place = remoteKey(deviceId, window.id);
    const { isLoaded, repos, status, services, pages } = useWindowInfo(place, isAway);
    const [side, setSide] = useState<DetachableKind>('diff');
    const lastPage = pages[0]?.at ?? 0;
    useEffect(() => {
        if (lastPage) setSide('preview');
    }, [lastPage]);
    const source = useMemo(() => remoteSource(place), [place]);
    const joined = repos.map(({ path }) => path).join('\n');
    const paths = useMemo(() => joined.split('\n').filter(Boolean), [joined]);
    const [part, setPart] = useState<WindowPart>('claude');
    const [box, width] = useWidth<HTMLDivElement>();
    const running = part === 'claude' ? window.isRunning : window.isShellRunning;
    const terminal = useMemo((): OpenTerminal => ({ id: remoteTerminal(deviceId, window.id, part), kind: part, cwd: folder, title, running }), [deviceId, window.id, part, folder, title, running]);
    const heading = (
        <>
            <Choice
                label={t.panels.whatRunsInTheWindow}
                value={part}
                options={[
                    ['claude', <><Icon name="chat" />{t.panels.claudeCode}</>],
                    ['shell', <><Icon name="terminal" />{t.panels.terminal}</>],
                ]}
                onChange={setPart}
            />
            <DeviceSign name={deviceName} />
        </>
    );
    const beside = (['diff', 'preview'] as const).filter((kind) => panels[kind]);
    const isWide = width >= BOTH;
    const isStacked = beside.length === 2 && !isWide;
    const current = beside.includes(side) ? side : beside[0];
    const hasSteps = panels.steps && width >= (beside.length > 0 ? STEPS_BESIDE_TWO : STEPS_BESIDE_ONE);
    const savePanels = (part: Partial<typeof panels>) => void attempt(() => api.request('saveSettings', { panels: { ...panels, ...part } }));
    const pickSide = (kind: DetachableKind) => {
        if (kind === current) return savePanels({ diff: false, preview: false });
        if (!panels[kind]) savePanels({ [kind]: true });
        setSide(kind);
    };
    const shared = width > 0 && !isWide ? { current, pick: pickSide } : undefined;
    const claude = window.isRunning && !isAway ? remoteTerminal(deviceId, window.id, 'claude') : undefined;
    const send = useMemo(() => {
        if (!claude) return {};
        // Behind the plain terminal Claude has to come to the front first, and that takes a moment.
        const deliver = async (how: 'sendText' | 'insertText', text: string) => {
            setPart('claude');
            for (let round = 0; round < DELIVERY_ROUNDS; round++) {
                if (await api.request(how, claude, text)) return true;
                await new Promise((done) => setTimeout(done, DELIVERY_EVERY));
            }
            return false;
        };
        return { onSend: (text: string) => deliver('sendText', text), onInsert: (text: string) => deliver('insertText', text) };
    }, [claude]);
    const insert = (text: string) => claude && void attempt(async () => send.onInsert?.(text)).then(() => focusTerminal(claude));
    const close = (kind: DetachableKind) => (shared ? pickSide(kind) : savePanels({ [kind]: false }));
    const panel = (kind: DetachableKind) =>
        kind === 'diff' ? (
            <DiffPanel repos={paths} sessionId={session.key} isActive={!isStacked || current === 'diff'} {...send} onClose={() => close('diff')} />
        ) : (
            // Until the project is known, a page would open among the wrong sign-ins.
            isLoaded && <RemotePreview place={place} home={paths[0] ?? ''} services={services} pages={pages} isAway={isAway} {...send} onClose={() => close('preview')} />
        );
    const columns = [
        ...(hasSteps ? [{ key: 'steps', weight: 12, min: 200, content: <StepsPanel detail={detail} /> }] : []),
        {
            key: 'terminal',
            weight: 44,
            min: 380,
            content: (
                <div className="claude-window">
                    <TerminalPanel key={terminal.id} terminal={terminal} detail={null} isActive heading={heading} fact={title} />
                    <footer className="claude-bar">
                        <div className="claude-tools">
                            <span className="remote-state">{state}</span>
                            {claude && (
                                <Popover icon="note" label={t.panels.templates} isMiddle>
                                    <PromptList onPick={insert} />
                                </Popover>
                            )}
                        </div>
                        {status && <ClaudeValues status={status} />}
                    </footer>
                </div>
            ),
        },
        ...(isStacked && current ? [{ key: 'side', weight: 36, min: 320, content: <SideStack kinds={beside} side={current}>{panel}</SideStack> }] : beside.map((kind) => ({ key: kind, weight: 36, min: 340, content: panel(kind) }))),
    ];
    const name = `remote-${columns.map(({ key }) => key).join('-')}`;
    return (
        <div className="view with-status remote-window" data-away={isAway || undefined}>
            <div ref={box}>
                <WorkSourceContext value={source}>
                    <ElsewhereContext value={repos}>{width > 0 && <Columns key={name} name={name} columns={columns} />}</ElsewhereContext>
                </WorkSourceContext>
            </div>
            <StatusBar isBeside={isBeside} shared={shared} kinds={KINDS} />
        </div>
    );
}
