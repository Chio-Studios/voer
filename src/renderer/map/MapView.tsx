import { appKey } from '../lib/keys.ts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { handControl } from '../hands/HandControl.ts';
import { api } from '../lib/api.ts';
import { resumable } from '../workplace/places.ts';
import { resumeWorkplace } from '../workplace/workplace.ts';
import { onLeaveWindow, openAllGitHub, openGitHubAt, showView, takesGitHubEscape } from '../lib/actions.ts';
import { PACKS, sounds } from '../lib/sound.ts';
import { sessionOf } from '../lib/seen.ts';
import { getState, setState, useStore, type View } from '../lib/store.ts';
import { smoothstep } from './attention.ts';
import { MapEngine } from './engine.ts';
import { CARD_AT } from './HeldWindow.ts';
import type { Stage } from './scene.ts';
import { setHud } from './focus.ts';
import { buildGraph, seatsOf } from './graph.ts';
import { PlaceBook, readPlaces } from './places.ts';
import { useNow } from '../lib/useNow.ts';
import { useWidth } from '../workspace/useWidth.ts';
import { cardOf, widgetOf } from '../widgets/hosts.ts';
import { useNeeds } from '../widgets/needs.ts';
import type { WidgetEntry } from '../../shared/widgets.ts';
import { KINDS, swapWidgets, titleOf } from '../widgets/kinds.ts';
import { saveWidgets } from '../widgets/manage.ts';
import { WidgetCards, Widgets } from '../widgets/Widgets.tsx';
import { lendStage } from '../intro/stage.ts';
import { isControl } from '../lib/scroll.ts';
import { openNodeMenu } from '../views/menus.ts';
import { pickPack, pickSort, toggle } from './controls.ts';
import { openTaskMenu } from './task-menu.ts';
import { EmptyMap } from './EmptyMap.tsx';
import { MapBar } from './MapBar.tsx';
import { cycle, getOptions, LAYOUTS, setOptions, sortsFor, toggleWidgets, useOptions, type Layout } from './options.ts';
import { useThemeSet } from '../workspace/useThemeSet.ts';

/** From here on there is room for the widgets left and right, below that all are in one column. */
const BOTH_SIDES = 1600;

/** Narrower than this a page shrinks as a whole. */
const LEAST_PAGE = 1100;

const nodeOf = (view: View) => (view.kind === 'terminal' ? (sessionOf(getState()) ?? view.id) : view.id);
const isInMaster = (target: EventTarget | null) => target instanceof Element && target.closest('.master, .pads, .github-drawer') !== null;
const isTyping = (target: EventTarget | null) => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

/** Sets the open window to match its card. Directly on the element, because it changes in every frame. */
function placeWindow(area: HTMLElement, stage: Stage | undefined): void {
    const main = area.closest('main');
    const map = area.closest<HTMLElement>('.map-view');
    if (!main || !map) return;
    if (stage) main.dataset.staging = stage.isMoving ? 'moving' : stage.isLive ? 'live' : 'resting';
    else delete main.dataset.staging;
    map.inert = stage === undefined && getState().view !== null;
    if (!stage) return;
    const { share } = stage;
    const [width, height] = [main.clientWidth, main.clientHeight];
    const isAlone = stage.isAlone === true;
    const pull = isAlone ? 0 : smoothstep((share - CARD_AT) / (1 - CARD_AT));
    // A card may stick out at the edge, a window moves into view while growing.
    const hold = isAlone ? 1 : smoothstep((share - CARD_AT) / 0.1);
    const within = (at: number, room: number) => at + (Math.max(0, Math.min(room * (1 - share), at)) - at) * hold;
    const left = within(stage.x + (width / 2 - stage.x) * pull - (width * share) / 2, width);
    const top = within(stage.y + (height / 2 - stage.y) * pull - (height * share) / 2, height);
    const place = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    main.style.setProperty('--stage', `${place} scale(${share.toFixed(4)})`);
    main.style.setProperty('--stage-opacity', (stage.opacity ?? smoothstep((share - CARD_AT) / 0.07)).toFixed(3));
    // Pages keep their text size and only get more room, like the cards. Below a readable width they shrink as a whole.
    const room = Math.min(width, Math.max(width * share, LEAST_PAGE));
    const scale = (width * share) / room;
    main.style.setProperty('--flow', `${place} scale(${scale.toFixed(4)})`);
    main.style.setProperty('--flow-width', `${room.toFixed(1)}px`);
    main.style.setProperty('--flow-height', `${((height * share) / scale).toFixed(1)}px`);
}

const PLACES = 'map-places';
const book = new PlaceBook(readPlaces(localStorage.getItem(PLACES)));

export function MapView() {
    const box = useRef<HTMLDivElement>(null);
    const cards = useRef<HTMLDivElement>(null);
    const labels = useRef<HTMLDivElement>(null);
    const pills = useRef<HTMLDivElement>(null);
    const back = useRef<HTMLCanvasElement>(null);
    const front = useRef<HTMLCanvasElement>(null);
    const engine = useRef<MapEngine>(undefined);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const data = useStore((state) => state.data);
    const view = useStore((state) => state.view);
    const options = useOptions();
    const [outer, outerWidth] = useWidth<HTMLDivElement>();
    const hasWidgets = options.widgetsIn.includes(options.layout);
    const hasCards = hasWidgets && options.layout === 'map';
    const hasColumns = hasWidgets && !hasCards;
    const isWide = outerWidth >= BOTH_SIDES;
    const { sessions, remotes, orders, terminals, projects, notes, github, settings, statuses, builds, services, approvals, ready } = data;
    const hideEnded = !options.ended;
    const hideNotes = !options.notes && !(options.layout === 'table' && options.table === 'note');
    const keep = hideEnded && view ? nodeOf(view) : '';
    const { widgets } = settings;
    const needs = useNeeds();
    const tools = useMemo(() => (hasCards ? widgets.map((entry) => ({ id: cardOf(entry.id), title: titleOf(entry), weight: KINDS[entry.kind].weight, need: needs[entry.id], color: KINDS[entry.kind].color })) : []), [hasCards, widgets, needs]);
    const now = useNow(30_000);
    const workplaces = useStore((state) => state.workplaces);
    const resumeKey = useMemo(() => [...resumable(workplaces, sessions, projects)].join('\n'), [workplaces, sessions, projects]);
    const places = useMemo(() => book.update(seatsOf({ sessions, remotes, terminals }), ready, Date.now()), [sessions, remotes, terminals, ready, now]);
    const graph = useMemo(() => buildGraph({ ...getState().data, sessions, remotes, orders, terminals, projects, notes, github, settings, statuses, builds, services, approvals }, now, { hideEnded, keep, hideTasks: !options.tasks, hideNotes, tools, resumable: new Set(resumeKey.split('\n')), taskChoice: { order: options.taskOrder, filter: options.layout === 'map' ? 'all' : options.taskFilter, showsUpdates: options.showsUpdates }, places }), [sessions, remotes, orders, terminals, projects, notes, github, settings, statuses, builds, services, approvals, hideEnded, keep, options.tasks, options.layout, options.taskOrder, options.taskFilter, options.showsUpdates, hideNotes, tools, now, resumeKey, places]);
    useEffect(() => localStorage.setItem(PLACES, JSON.stringify(places)), [places]);

    useEffect(() => {
        if (!box.current || !cards.current || !labels.current || !pills.current || !back.current || !front.current) return;
        const area = box.current;
        let orderBefore: WidgetEntry[] | undefined;
        const map = new MapEngine(
            { box: area, cards: cards.current, labels: labels.current, pills: pills.current, back: back.current, front: front.current },
            {
                onOpen: (node) => node.view && showView(node.view),
                onFocus: (node) => setHud({ node }),
                onZoom: (zoom) => setHud({ zoom: Math.round(zoom * 100) / 100 }),
                onHeading: openTaskMenu,
                onGitHub: (task) => (task ? openGitHubAt(task) : openAllGitHub()),
                onHub: (hub) => setOptions({ hub }),
                onMenu: (node, x, y) => openNodeMenu(node, x, y),
                onLeave: () => setState({ view: null, beside: null }),
                onStage: (stage) => placeWindow(area, stage),
                onPass: setOptions,
                onSwap: (moved, over) => {
                    if (!moved || !over) return void (orderBefore = undefined);
                    // Always swapped from the beginning, otherwise all those merely dragged across would move along.
                    orderBefore ??= getState().data.settings.widgets;
                    void saveWidgets(swapWidgets(orderBefore, widgetOf(moved), widgetOf(over)));
                },
                onMove: (id, shift) => setOptions({ moved: { ...getOptions().moved, [id]: shift } }),
            },
        );
        engine.current = map;
        const onClick = (event: MouseEvent) => {
            const button = event.target instanceof Element ? event.target.closest('.card-resume') : null;
            const project = button?.closest<HTMLElement>('.card')?.dataset.id;
            if (project) void resumeWorkplace(project);
        };
        area.addEventListener('click', onClick);
        const observer = new ResizeObserver(() => setSize({ width: area.clientWidth, height: area.clientHeight }));
        observer.observe(area);
        return () => {
            observer.disconnect();
            area.removeEventListener('click', onClick);
            map.dispose();
        };
    }, []);

    useEffect(() => engine.current?.setGraph(graph), [graph]);
    useEffect(() => engine.current?.setOptions(options), [options]);
    // After `/clear` the same window shows another session. Only after the map knows it.
    const shown = useStore((state) => (state.view?.kind === 'terminal' ? sessionOf(state) : undefined));
    useEffect(() => {
        if (shown) engine.current?.keep(shown);
    }, [shown]);
    useEffect(() => {
        if (size.width) engine.current?.resize(size.width, size.height);
    }, [size]);
    const themeSet = useThemeSet();
    useEffect(() => sounds.setEnabled(settings.sound), [settings.sound]);
    useEffect(() => {
        // The colors only apply once App has set the attribute on the document.
        const timer = requestAnimationFrame(() => engine.current?.retheme());
        return () => cancelAnimationFrame(timer);
    }, [themeSet, settings.fewColors]);

    // Before the window is seen for the first time, otherwise it would flash up in full size.
    useLayoutEffect(() => {
        if (view) engine.current?.hold(nodeOf(view));
        else engine.current?.release();
        if (box.current && !view) placeWindow(box.current, undefined);
    }, [view]);

    useEffect(() => lendStage({ cards: () => engine.current?.introCards ?? [], place: (places) => engine.current?.stage(places) }), []);
    useEffect(() => onLeaveWindow({ leave: () => engine.current?.leave(), stepOut: () => engine.current?.stepOut() }), []);

    useEffect(() => {
        const onWheel = (event: WheelEvent) => {
            if (!(event.ctrlKey || event.metaKey) || !getState().view || getState().overlay) return;
            // In the terminal and the diff the same movement would otherwise scroll.
            event.preventDefault();
            event.stopPropagation();
            engine.current?.zoomWindow(event);
        };
        const zoom = (key: string) => {
            if (getState().overlay) return false;
            if (key === '-') engine.current?.stepOut();
            else if (key === '+' || key === '=') engine.current?.stepIn();
            else return false;
            return true;
        };
        const onKey = (event: KeyboardEvent) => {
            const key = appKey(event);
            if (key !== undefined && zoom(key)) event.preventDefault();
        };
        const stop = api.on('shortcut', zoom);
        addEventListener('wheel', onWheel, { capture: true, passive: false });
        addEventListener('keydown', onKey, true);
        return () => {
            stop();
            removeEventListener('wheel', onWheel, true);
            removeEventListener('keydown', onKey, true);
        };
    }, []);

    const show = useCallback((layout: Layout) => {
        const seen = engine.current?.lastSeen;
        setOptions({ layout, filter: '', ...(getOptions().table === 'note' && getOptions().sort === 'state' ? { sort: 'recent' as const } : {}), ...(layout === 'orbit' && getOptions().layout !== 'orbit' && seen && !seen.startsWith('folder:') ? { hub: seen } : {}) });
    }, []);
    const reset = useCallback(() => {
        sounds.playReset();
        setOptions({ moved: {}, hub: '', filter: '', sort: 'recent', autopilot: false });
        engine.current?.goHome();
    }, []);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (getState().view || getState().overlay || getState().menu || (event.key === 'Escape' && takesGitHubEscape()) || isInMaster(event.target) || event.metaKey || event.ctrlKey || event.altKey || (isTyping(event.target) && event.key !== 'Escape')) return;
            const current = getOptions();
            const keys: Record<string, () => void> = {
                arrowleft: () => engine.current?.walk(-1, 0),
                arrowright: () => engine.current?.walk(1, 0),
                arrowup: () => engine.current?.walk(0, -1),
                arrowdown: () => engine.current?.walk(0, 1),
                w: () => toggleWidgets(),
                escape: () => (current.filter ? setOptions({ filter: '' }) : engine.current?.goHome()),
                '+': () => engine.current?.zoomBy(1.6),
                '-': () => engine.current?.zoomBy(1 / 1.6),
                v: () => show(cycle(LAYOUTS, current.layout)),
                s: () => pickSort(cycle(sortsFor(current).map(([key]) => key), current.sort)),
                a: () => toggle({ autopilot: !current.autopilot }),
                l: () => toggle({ lens: !current.lens }),
                g: () => toggle({ tasks: !current.tasks }),
                n: () => toggle({ notes: !current.notes }),
                k: handControl.toggle,
                z: handControl.toggleZoomLock,
                b: () => toggle({ ended: !current.ended }),
                p: () => pickPack(cycle(PACKS.map(([key]) => key), current.pack)),
                m: () => void api.request('saveSettings', { sound: !getState().data.settings.sound }),
                r: reset,
            };
            // Enter and space belong to a button if it has the focus.
            if (event.key === 'Enter' && !isControl(event.target)) return engine.current?.openFocused();
            const run = keys[event.key.toLowerCase()];
            if (!run) return;
            event.preventDefault();
            run();
        };
        addEventListener('keydown', onKey);
        return () => removeEventListener('keydown', onKey);
    }, [show, reset]);

    return (
        <div ref={outer} className="map-view">
            <MapBar onShow={show} />
            <div className="map-row">
            {hasColumns && <Widgets side={isWide ? 'left' : 'all'} />}
            <div ref={box} className={`map ${options.layout}`} data-shapes={options.shapes}>
                <canvas ref={back} />
                <div ref={labels} className="labels" />
                <div ref={cards} className="cards" />
                <div ref={pills} className="labels pills" />
                <canvas ref={front} className="front" />
                <EmptyMap />
                <i className="corner top left" />
                <i className="corner top right" />
                <i className="corner bottom left" />
                <i className="corner bottom right" />
            </div>
            {isWide && hasColumns && <Widgets side="right" />}
            {hasCards && <WidgetCards />}
            </div>
        </div>
    );
}
