import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { closeTerminal, showMap, showShell, showView, toggleGitHub, toggleMaster, togglePads } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count } from '../lib/format.ts';
import { appKey, hasMainKey, keys, pressOf } from '../lib/keys.ts';
import { sounds } from '../lib/sound.ts';
import { projectColor } from '../lib/colors.ts';
import { getState, notice, setState, useStore } from '../lib/store.ts';
import { isStuck } from '../lib/team.ts';
import { useNow } from '../lib/useNow.ts';
import { useUpdate } from '../lib/useLive.ts';
import { openUrl } from '../lib/tasks.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { waitingItems } from '../lib/waiting.ts';
import { PRODUCT } from '../../shared/product.ts';
import { HeaderStatus } from './HeaderStatus.tsx';
import { openWindowMenu } from './menus.ts';
import { masterTab, needsYou, openTabs, STATE_TEXT, type Tab } from '../lib/tabs.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { UpdateHint } from '../settings/UpdateHint.tsx';
import { WatchMenu } from '../watches/WatchMenu.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

/** The session currently shown large. */
function TabButton({ tab, steps, project, color, onClose }: { tab: Tab; steps: number | undefined; project: string | undefined; color: string | undefined; onClose: () => void }) {
    return (
        <div className={`tab ${tab.state}`} data-current="true" data-mark={color ? '' : undefined} style={{ '--mark': color } as CSSProperties} onContextMenu={(event) => openWindowMenu(tab.view, tab.title, project, event.clientX, event.clientY)}>
            <Button title={tab.title} aria-current="true" onClick={() => showView(tab.view)}>
                <StateSign state={tab.state} steps={steps} />
                <b>{tab.title}</b>
                <small>{tab.line}</small>
            </Button>
            {tab.terminal && (
                <CloseButton className="close" aria-label={t.panels.close2(tab.title)} onClick={onClose} />
            )}
        </div>
    );
}

/** In a text field ⌘A means “select all”. To the browser the terminal is one too, but it does not count here. */
const isTextField = (target: EventTarget | null) => target instanceof HTMLElement && target.matches('input, textarea, [contenteditable="true"]') && !target.closest('.xterm');

/** The master is almost always ready, its icon already says so. */
const MASTER_SAYS = new Set<Tab['state']>(['busy', 'asks', 'done', 'paused']);

/** Open sessions are on the map; here only what is currently visible. */
export function TopBar() {
    const sessions = useStore((state) => state.data.sessions);
    const remotes = useStore((state) => state.data.remotes);
    const terminals = useStore((state) => state.data.terminals);
    const view = useStore((state) => state.view);
    const beside = useStore((state) => state.beside);
    const projects = useStore((state) => state.data.projects);
    const settings = useStore((state) => state.data.settings);
    const projectOfTab = (tab: Tab) => {
        const repos = sessions.find((session) => session.id === (tab.terminal?.sessionId ?? tab.view.id))?.repos ?? [];
        return tab.terminal?.project ?? repos.find((repo) => repo !== settings.workspace);
    };
    const tabs = useMemo(() => openTabs({ sessions, terminals }), [sessions, terminals]);
    const shown = [view, beside].flatMap((entry) => tabs.find((tab) => tab.view.id === entry?.id) ?? []);
    const github = useStore((state) => state.data.github);
    const waiting = useMemo(() => waitingItems({ sessions, remotes, terminals, github }).length, [sessions, remotes, terminals, github]);
    const [closing, setClosing] = useState<Tab>();
    const arePadsOpen = useStore((state) => state.arePadsOpen);
    const isGitHubOpen = useStore((state) => state.isGitHubOpen);
    const freshIssues = useStore((state) => state.data.freshIssues.length);
    const toApprove = useStore((state) => state.data.approvals.filter((entry) => entry.state === 'open').length);
    const isApproving = useStore((state) => state.data.approvals.some((entry) => entry.state !== 'passed'));
    const now = useNow(30_000);
    const workers = sessions.filter((session) => session.lead);
    const stuck = workers.filter((worker) => isStuck(worker, now)).length;
    const isMasterOpen = useStore((state) => state.isMasterOpen);
    const master = useMemo(() => masterTab({ sessions, terminals }), [sessions, terminals]);
    const isTest = useUpdate()?.role === 'test';
    const lastJump = useRef('');
    const alerted = useRef(new Set<string>());

    useEffect(() => {
        const waiting = tabs.filter((tab) => needsYou(tab.state)).map((tab) => tab.key);
        if (waiting.some((key) => !alerted.current.has(key))) sounds.playSoundCheck();
        alerted.current = new Set(waiting);
    }, [tabs]);

    const close = (tab: Tab) => {
        if (!tab.terminal) return;
        if (tab.state === 'busy' || tab.state === 'asks') setClosing(tab);
        else void closeTerminal(tab.terminal.id);
    };

    useEffect(() => {
        /** In turn to the next one that needs something; a PR opens in the browser. */
        const jump = () => {
            const items = waitingItems(getState().data);
            const at = items.findIndex((item) => item.key === lastJump.current);
            const next = items[(at + 1) % Math.max(1, items.length)];
            if (!next) return notice(t.panels.nothingIsWaitingForYou);
            lastJump.current = next.key;
            if (next.view) {
                const { id } = next.view;
                showView(next.view);
                // It may be open already, then the cursor is the only thing that shows where to answer.
                setTimeout(() => focusTerminal(id), 60);
            } else if (next.pull) {
                openUrl(next.pull.url);
                notice(t.panels.opensInTheBrowser(next.title));
            }
        };
        const press = (key: string): boolean => {
            const current = tabs.find((tab) => tab.view.id === view?.id);
            const target = /^[1-9]$/.test(key) ? tabs[Number(key) - 1] : undefined;
            if (target) showView(target.view);
            else if (key === '0') showMap();
            else if (key === 'o') setState({ overlay: getState().overlay === 'overview' ? null : 'overview' });
            else if (key === 'a') setState({ overlay: getState().overlay === 'team' ? null : 'team' });
            else if (key === 'd') current?.terminal?.kind === 'claude' && void showShell(current.terminal.id, !getState().shells.includes(current.terminal.id));
            else if (key === 'p') setState({ overlay: getState().overlay === 'approvals' ? null : 'approvals' });
            else if (key === 'k') setState({ overlay: 'finder' });
            else if (key === 'g') toggleGitHub();
            else if (key === 'n') setState({ overlay: 'issue' });
            else if (key === 't') setState({ overlay: 'new' });
            else if (key === 'j') jump();
            else if (key === 'l') toggleMaster();
            else if (key === 'e') togglePads();
            else if (key === ',') setState({ overlay: 'settings' });
            else if (key === 'w') current ? close(current) : showMap();
            else return false;
            return true;
        };
        const step = (by: number) => {
            const at = tabs.findIndex((tab) => tab.view.id === view?.id);
            const next = tabs[(at + by + tabs.length) % Math.max(1, tabs.length)];
            if (next) showView(next.view);
        };
        const onKey = (event: KeyboardEvent) => {
            const key = appKey(event);
            if (event.key === 'a' && isTextField(event.target)) return;
            // Caught before the terminal, otherwise the arrows land there as input.
            if (hasMainKey(event) && event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                step(event.key === 'ArrowLeft' ? -1 : 1);
                event.preventDefault();
                event.stopPropagation();
            } else if (key !== undefined && press(key)) event.preventDefault();
        };
        const stop = api.on('shortcut', press);
        addEventListener('keydown', onKey, true);
        return () => {
            stop();
            removeEventListener('keydown', onKey, true);
        };
    });

    return (
        <header className="topbar">
            <div className="bar-set">
                <Button className="home" title={t.panels.toTheMap0} onClick={showMap}>
                    <i className="dot busy" />
                    {isTest ? t.panels.testVersion : PRODUCT}
                </Button>
                <Button className={`master-button ${master?.state ?? ''}`} aria-pressed={isMasterOpen} title={t.panels.theSessionThatOverseesAll(master ? STATE_TEXT[master.state] : t.panels.off)} onClick={toggleMaster}>
                    <i className="master-orb" />
                    {t.panels.master}
                    {master && MASTER_SAYS.has(master.state) && <small>{STATE_TEXT[master.state]}</small>} <kbd>{keys('⌘L')}</kbd>
                </Button>
            </div>
            <nav aria-label={t.panels.currentlyInView}>
                {shown.map((tab) => (
                    <TabButton key={tab.key} tab={tab} steps={sessions.find((session) => session.id === (tab.terminal?.sessionId ?? tab.view.id))?.toolCount} project={projectOfTab(tab)} color={projectColor({ projects, settings }, projectOfTab(tab))} onClose={() => close(tab)} />
                ))}
            </nav>
            {(waiting > 0 || isApproving) && (
                <div className="bar-set" data-needs={waiting + toApprove > 0 || undefined}>
                    {waiting > 0 && (
                        <Button title={t.panels.toTheNextOne} onClick={() => dispatchEvent(new KeyboardEvent('keydown', pressOf('j')))}>
                            <b className="bar-count">{waiting}</b> {t.panels.waiting} <kbd>{keys('⌘J')}</kbd>
                        </Button>
                    )}
                    {isApproving && (
                        <Button title={t.panels.whatIsFinishedAndWaiting} onClick={() => setState({ overlay: 'approvals' })}>
                            {toApprove > 0 && <b className="bar-count">{toApprove}</b>} {toApprove === 1 ? t.panels.approval : t.panels.approvals} <kbd>{keys('⌘P')}</kbd>
                        </Button>
                    )}
                </div>
            )}
            <UpdateHint />
            <WatchMenu />
            <div className="bar-set">
                {workers.length > 0 && (
                    <Button icon="team" title={t.panels.whoIsWorking} onClick={() => setState({ overlay: 'team' })}>
                        {t.panels.team} <b className="bar-count" data-alert={stuck > 0 || undefined} title={stuck > 0 ? t.panels.ofThemSilent(stuck) : undefined}>{workers.length}</b> <kbd>{keys('⌘A')}</kbd>
                    </Button>
                )}
                <Button icon="overview" aria-label={t.panels.overview} title={`${t.panels.overview}: ${t.panels.whatIsOpen}`} onClick={() => setState({ overlay: 'overview' })}>
                    <span className="bar-name">{t.panels.overview}</span> <kbd>{keys('⌘O')}</kbd>
                </Button>
                <Button icon="pull" aria-label={t.panels.github} aria-pressed={isGitHubOpen} title={`${t.panels.github}: ${t.panels.prsIssuesAndRoadmapsG}`} onClick={toggleGitHub}>
                    <span className="bar-name">{t.panels.github}</span> {freshIssues > 0 && <b className="bar-count" title={count(freshIssues, t.panels.newIssue, t.panels.newIssues)}>{freshIssues}</b>} <kbd>{keys('⌘G')}</kbd>
                </Button>
                <Button icon="note" aria-label={t.panels.notepads} aria-pressed={arePadsOpen} title={t.panels.notepadsE} onClick={togglePads}>
                    <span className="bar-name">{t.panels.notepads}</span> <kbd>{keys('⌘E')}</kbd>
                </Button>
            </div>
            <HeaderStatus />
            <div className="bar-set">
                <Button icon="plus" title={t.panels.newWindowT} onClick={() => setState({ overlay: 'new' })}>
                    {t.panels.new2} <kbd>{keys('⌘T')}</kbd>
                </Button>
                <Button icon="search" title={t.panels.searchEverythingK} onClick={() => setState({ overlay: 'finder' })}>
                    {t.panels.search} <kbd>{keys('⌘K')}</kbd>
                </Button>
                <Button icon="settings" aria-label={t.panels.settings2} title={t.panels.settings} onClick={() => setState({ overlay: 'settings' })} />
            </div>
            {closing?.terminal && (
                <div className="veil" role="alertdialog" aria-label={t.panels.closeSession}>
                    <div className="dialog">
                        <h2>{t.panels.text}{closing.title}{t.panels.isStillWorking}</h2>
                        <p>{t.panels.closingStopsTheWork}</p>
                        <div className="actions">
                            <Button variant="primary" autoFocus onClick={() => setClosing(undefined)}>
                                {t.panels.leaveOpen}
                            </Button>
                            <Button
                                onClick={() => {
                                    if (closing.terminal) void closeTerminal(closing.terminal.id);
                                    setClosing(undefined);
                                }}
                            >
                                {t.panels.close}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </header>
    );
}
