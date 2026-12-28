import type { WebviewTag } from 'electron';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { isImagesUrl } from '../../shared/images.ts';
import { isLocalPage } from '../../shared/local-page.ts';
import { previewArea } from '../../shared/preview-area.ts';
import { ownRepos, splitServices } from '../../shared/scope.ts';
import type { PreviewWidth, Service, ShownPage } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count } from '../lib/format.ts';
import { useWorkSource } from '../lib/work-source.ts';
import { keepPreviewPlace, previewPlace } from '../lib/preview-memory.ts';
import { simulatorUrl, udidOf, type Simulator } from '../../shared/simulator.ts';
import { notice, setState, useStore } from '../lib/store.ts';
import { SimulatorScreen } from './SimulatorScreen.tsx';
import { ImageChoice } from './ImageChoice.tsx';
import { PreviewUseLine } from './PreviewUseLine.tsx';
import { useMarking } from './useMarking.tsx';
import { usePreviewUse } from './usePreviewUse.ts';
import { Console, usePageLog } from './Console.tsx';
import { Empty, Panel } from './Panel.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Choice, Toggles } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

interface PreviewPanelProps {
    /** The Claude window this preview belongs to. */
    terminalId?: string | undefined;
    repos: string[];
    /** Project whose sign-ins apply here, empty without one. */
    home: string;
    sessionId?: string | undefined;
    /** Ports that appeared in the session, the latest first. */
    ports: number[];
    /** Pages Claude wants to show here, the latest first. */
    pages?: ShownPage[];
    /** Page wanted from outside, for example from the status bar. */
    wanted?: { url: string; at: number } | undefined;
    onSend?: (text: string) => Promise<boolean>;
    onInsert?: (text: string) => Promise<boolean>;
    /** With the master and in the project view: there the preview does not belong to the parts of the window. */
    onClose?: () => void;
    /** The pages run on another device. */
    there?: PreviewThere;
}

export interface PreviewThere {
    /** Where `localhost` is the other device. */
    area: string;
    services: Service[];
    isAway: boolean;
}

const CONSOLE = 'preview-console';
/** Metro's output belongs to the simulator. */
const METRO = 8081;
const NO_PAGES: ShownPage[] = [];
const NO_SIMULATORS: Simulator[] = [];
/** Only pages from this computer open by themselves, everything else only on a click. */
export const isLocal = (url: string) => udidOf(url) !== undefined || isImagesUrl(url) || isLocalPage(url);
const addressOf = (service: Service) => `http://localhost:${service.port}/`;

/** The most recently used first. */
function sortPages(services: Service[], ports: number[]): Service[] {
    const rank = ({ port }: Service) => (ports.includes(port) ? ports.indexOf(port) : ports.length);
    return services.filter((service) => service.isPage).sort((a, b) => rank(a) - rank(b));
}

function asUrl(value: string): string {
    const text = value.trim();
    if (/^https?:\/\//.test(text)) return text;
    return /^(localhost|127\.|\d+$)/.test(text) ? `http://${/^\d+$/.test(text) ? `localhost:${text}` : text}` : `https://${text}`;
}

/** An area can't be changed on a running web page, so everything starts anew with another one. */
export function PreviewPanel(props: PreviewPanelProps) {
    const projects = useStore((state) => state.data.projects);
    const isRead = useStore((state) => state.data.projectsAt > 0);
    const isSeparate = useStore((state) => state.data.settings.separateLogins);
    // Only the list of projects says whether this is a worktree.
    if (isSeparate && props.home && !isRead) return null;
    const area = previewArea(props.home, projects, isSeparate);
    return <PreviewContent key={area} area={area} {...props} />;
}

export function PreviewContent({ area, terminalId, repos, sessionId, ports, pages = NO_PAGES, wanted, onSend, onInsert, onClose, there }: PreviewPanelProps & { area: string }) {
    const ownServices = useStore((state) => state.data.services);
    const services = there?.services ?? ownServices;
    const source = useWorkSource();
    const shells = useStore((state) => state.data.shells);
    const workspace = useStore((state) => state.data.settings.workspace);
    const places = useMemo(() => ownRepos(repos, workspace), [repos, workspace]);
    const { own, other } = useMemo(() => {
        if (there) return { own: sortPages(services, ports), other: [] };
        const split = splitServices(services, shells, { repos, workspace, sessionId });
        return { own: sortPages(split.own, ports), other: sortPages(split.other, ports) };
    }, [services, shells, repos, workspace, sessionId, ports, there !== undefined]);
    const [isShowingAll, setShowingAll] = useState(false);
    const memory = terminalId ?? sessionId ?? repos.join(' ');
    // A web view that has just started with the project's own page ignores a change of address right after.
    const [chosen, setChosen] = useState(() => (pages[0] && isLocal(pages[0].url) && pages[0].at > previewPlace(memory).shownAt ? pages[0].url : previewPlace(memory).url));
    const [address, setAddress] = useState('');
    const [failure, setFailure] = useState('');
    const [width, setWidth] = useState<PreviewWidth>('full');
    const web = useRef<WebviewTag>(null);
    const isReady = useRef(false);
    const projects = useStore((state) => state.data.projects);
    const nameOf = (service: Service) => projects.find((project) => project.path === service.repo)?.name ?? service.title;
    // Whoever only looks something up in a second project does not want its page to appear by itself.
    const main = own.find((service) => service.repo === places[0]);
    const suggested = main ? addressOf(main) : '';
    const lastPage = useRef('');
    const board = pages.find((page) => page.url === chosen && page.images);
    // If someone takes the shown images away, what was visible before is back.
    const url = isImagesUrl(chosen) && !board ? lastPage.current || suggested : chosen || suggested;
    const device = udidOf(url);
    const isPage = !device && !board;
    // The page stays loaded behind simulator and images, otherwise it would be new when switching back.
    if (isPage) lastPage.current = url;
    const pageUrl = lastPage.current;
    const use = usePreviewUse({ terminalId: there ? undefined : terminalId, web, hasPage: pageUrl !== '', onWidth: setWidth });
    const ownSimulators = useStore((state) => state.data.simulators);
    const simulators = there ? NO_SIMULATORS : ownSimulators;
    const running = simulators.filter(({ state, udid }) => simulatorUrl(udid) === url || (state === 'on' && (isShowingAll || previewPlace(memory).simulators.includes(udid))));
    const hidden = other.length + simulators.filter((simulator) => simulator.state === 'on' && !running.includes(simulator)).length;
    const chooseSimulator = (x: number, y: number) => setState({ menu: { x, y, title: t.panels.simulator, items: simulators.map(({ udid, name, system }) => ({ label: `${name}, ${system}`, run: () => open(simulatorUrl(udid)) })) } });

    // The page once shown stays, even if another service is added later.
    useEffect(() => {
        if (!chosen && suggested) setChosen(suggested);
    }, [chosen, suggested]);

    useEffect(() => {
        const view = web.current;
        if (!view) return;
        const moved = (event: Event & { url?: string; isMainFrame?: boolean }) => {
            if (event.isMainFrame === false) return;
            const now = event.url ?? view.getURL();
            setAddress(now);
            setFailure('');
            keepPreviewPlace(memory, { url: now });
        };
        const failed = (event: Event & { errorCode?: number; isMainFrame?: boolean }) => {
            // -3 only means that a newer page has replaced the old one.
            if (event.isMainFrame && event.errorCode !== -3) setFailure(t.panels.thisPageIsNotResponding);
        };
        // Pages with autofocus would grab the keyboard while loading.
        const release = () => {
            // The page itself stays at its original size even if the interface is enlarged.
            view.setZoomFactor(1);
            view.removeEventListener('did-finish-load', release);
            if (document.activeElement === view) view.blur();
        };
        const ready = () => void (isReady.current = true);
        view.addEventListener('dom-ready', ready);
        view.addEventListener('did-finish-load', release);
        view.addEventListener('did-navigate', moved);
        view.addEventListener('did-navigate-in-page', moved);
        view.addEventListener('did-fail-load', failed);
        return () => {
            isReady.current = false;
            view.removeEventListener('dom-ready', ready);
            view.removeEventListener('did-finish-load', release);
            view.removeEventListener('did-navigate', moved);
            view.removeEventListener('did-navigate-in-page', moved);
            view.removeEventListener('did-fail-load', failed);
        };
    }, [pageUrl !== '']);

    const [hasConsole, setConsole] = useState(() => localStorage.getItem(CONSOLE) === 'on');
    const toggleConsole = () => {
        localStorage.setItem(CONSOLE, hasConsole ? 'off' : 'on');
        setConsole(!hasConsole);
    };
    const pageLog = usePageLog(web, pageUrl !== '');
    const shownPort = URL.canParse(address || pageUrl) ? Number(new URL(address || pageUrl).port) || undefined : undefined;
    const isServed = !there?.isAway && shownPort !== undefined && services.some((service) => service.port === shownPort);
    // If the service only arrives after the page, for example when carrying on, nobody else would reload it.
    useEffect(() => {
        if (isServed && failure) open(address || pageUrl);
    }, [isServed]);
    const marking = useMarking(web, address || url, { onSend, onInsert });
    const newest = pages[0];
    const shown = useRef(previewPlace(memory).shownAt);
    useEffect(() => {
        const next = [newest && isLocal(newest.url) ? { url: newest.url, at: newest.at } : undefined, wanted].filter((entry) => entry !== undefined).sort((a, b) => b.at - a.at)[0];
        if (!next || next.at <= shown.current) return;
        shown.current = next.at;
        keepPreviewPlace(memory, { shownAt: next.at });
        open(next.url);
    }, [newest, wanted]);

    const open = (next: string) => {
        setFailure('');
        const udid = udidOf(next);
        keepPreviewPlace(memory, { url: next, ...(udid ? { simulators: [...new Set([...previewPlace(memory).simulators, udid])] } : {}) });
        if (udid || isImagesUrl(next)) return setChosen(next);
        setAddress(next);
        if (next !== chosen) setChosen(next);
        // A web view that is just being created throws on every call and loads the address anyway.
        else if (!isReady.current) return;
        else if (web.current?.getURL() === next) web.current.reload();
        else void web.current?.loadURL(next).catch(() => undefined);
    };
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (address.trim()) open(asUrl(address));
    };
    const sendPicture = async () => {
        const id = web.current?.getWebContentsId();
        const path = id === undefined ? '' : await attempt(() => source.picture(id));
        if (!path) return;
        if (await onSend?.(t.panels.lookAtThisImage(address || url, path))) notice(t.panels.imageSentToClaude);
    };

    return (
        <Panel
            title={t.panels.preview}
            {...(onClose ? {} : { kind: 'preview' as const })}
            className="preview"
            isUsed={use !== undefined}
            fact={use && <PreviewUseLine use={use} />}
            tools={onClose && <CloseButton className="panel-icon" aria-label={t.panels.closePreview} onClick={onClose} />}
            bar={
                <>
                    {url && isPage && (
                        <Choice
                            label={t.panels.width}
                            value={width}
                            options={[
                                ['full', t.panels.wide],
                                ['phone', t.panels.phone],
                            ]}
                            icons={{ full: 'desktop', phone: 'phone' }}
                            onChange={setWidth}
                        />
                    )}
                    <Toggles options={[{ key: 'console', label: t.panels.console, icon: 'terminal', isOn: hasConsole }]} onToggle={toggleConsole} />
                    <span className="gap" />
                    {url && isPage && (
                        <>
                            <Button icon="pick" aria-pressed={marking.isPicking} title={t.panels.clickAnElementOrDraw} onClick={marking.toggle}>
                                {marking.isPicking ? t.panels.cancel : t.panels.mark}
                            </Button>
                            {onSend && <Button icon="picture" onClick={() => void sendPicture()}>{t.panels.imageToClaude}</Button>}
                            {!there && (
                                <Button icon="browser" title={t.panels.openInTheNormalBrowser} onClick={() => void api.request('openExternal', address || url)}>
                                    {t.panels.browser}
                                </Button>
                            )}
                        </>
                    )}
                </>
            }
        >
            {isPage && (
                <form className="address" onSubmit={submit}>
                    <Button icon="back" aria-label={t.panels.back} title={t.panels.back} onClick={() => web.current?.goBack()} />
                    <Button icon="reload" aria-label={t.panels.reload} title={t.panels.reload} onClick={() => web.current?.reload()} />
                    <input aria-label={t.panels.address} value={address || url} placeholder="localhost:3000" spellCheck={false} onFocus={(event) => event.target.select()} onChange={(event) => setAddress(event.target.value)} />
                </form>
            )}
            {pages.length > 0 && (
                <ul className="shown-pages">
                    {pages.map((page) => (
                        <li key={page.url}>
                            <Button aria-pressed={(isPage ? address || url : url) === page.url} title={page.images ? page.title : page.url} onClick={() => open(page.url)}>
                                <b>{page.title}</b>
                                <span>{page.note || (page.images ? count(page.images.length, t.panels.image, t.panels.images) : udidOf(page.url) ? t.panels.simulator : page.url)}</span>
                            </Button>
                            {!there && <CloseButton aria-label={t.panels.remove2(page.title)} onClick={() => void api.request('hidePage', page.terminalId, page.url)} />}
                        </li>
                    ))}
                </ul>
            )}
            {own.length + hidden + simulators.length > 0 && (
                <div className="repos">
                    {[...own, ...(isShowingAll ? other : [])].map((service) => (
                        <Button key={service.port} aria-pressed={isPage && (address || url).startsWith(addressOf(service).slice(0, -1))} className={own.includes(service) ? '' : 'quiet'} title={`${service.title}\n${service.cwd}`} onClick={() => open(addressOf(service))}>
                            :{service.port} {places.length > 1 || other.includes(service) ? nameOf(service) : service.title}
                        </Button>
                    ))}
                    {running.map(({ udid, name }) => (
                        <Button key={udid} aria-pressed={device === udid} onClick={() => open(simulatorUrl(udid))}>
                            {name}
                        </Button>
                    ))}
                    {simulators.length > running.length && (
                        <Button icon="plus" onClick={(event) => chooseSimulator(event.clientX, event.clientY)}>
                            {t.panels.simulator}
                        </Button>
                    )}
                    {(hidden > 0 || isShowingAll) && (
                        <Button icon="overview" className="show-all" aria-pressed={isShowingAll} title={t.panels.pagesAndSimulatorsThatDont} onClick={() => setShowingAll(!isShowingAll)}>
                            {isShowingAll ? t.panels.onlyOwn : t.panels.showAll}
                        </Button>
                    )}
                </div>
            )}
            {device && <SimulatorScreen key={device} udid={device} onSend={onSend} onInsert={onInsert} />}
            {board && <ImageChoice key={board.url} page={board} />}
            {!url && <Empty>{t.panels.thisOnlyShowsWhatBelongs}</Empty>}
            {failure && isPage && <Empty>{failure}</Empty>}
            {pageUrl && (
                <div className={`page ${width}`} hidden={failure !== '' || !isPage}>
                    <webview ref={web as never} src={pageUrl} partition={area} />
                </div>
            )}
            {hasConsole && <Console repos={there ? [] : places} sessionId={there ? undefined : sessionId} port={device ? METRO : there ? undefined : shownPort} pageLog={pageLog} onSend={onSend} onInsert={onInsert} />}
            {marking.overlay}
        </Panel>
    );
}
