import { isControl, isWidgetHandle, scrollerOf, WheelGesture, zoomDelta } from '../lib/scroll.ts';
import { isInSight, onInSight } from '../lib/in-sight.ts';
import { panFor, sounds, zoomSound } from '../lib/sound.ts';
import { approach, distanceTo, screenRect, type Lens } from './attention.ts';
import { Card } from './card.ts';
import { isWaiting, sorted, type Graph, type MapNode } from './graph.ts';
import { arrange, defaultHub, ROW, ROW_GAP, TABLE_HEAD, type Arrangement, type Rect, worldSize } from './layouts.ts';
import { AROUND, HeldWindow } from './HeldWindow.ts';
import type { IntroCard, Staged } from '../intro/finds.ts';
import { MapCamera, type CameraSpot } from './MapCamera.ts';
import { MapDrag } from './MapDrag.ts';
import { closestTo, neighborOf, settle, spread } from './motion.ts';
import { getOptions, type MapOptions } from './options.ts';
import { carried, halt, setOff } from './moves.ts';
import { anchorsAt, Travel } from './travel.ts';
import { toScreen } from './draw.ts';
import { NO_PLACES, passOn, type Places } from './places.ts';
import { isStill } from './still.ts';
import { Painter, type Current } from './Painter.ts';
import { centerOf, isOpenFolder, ROW_BLOOM, type Hooks, type Item, type Label, type MapSurfaces, type Scene } from './scene.ts';
import { t } from '../../texts/index.ts';

const MIN_ZOOM = 0.7;
/** Between two cards the mouse is still on them. */
const BESIDE = 24;
const LEFT_FOR = 350;
const YOUNG = 8000;
const OPENS_WITHIN = 1500;
const SOFT_FRAMES = 14;
const TOUR_STEP = 3200;
const TOUR_PAUSE = 4000;
/** At this width a widget shows everything, a click no longer has to bring it closer. */
const READABLE = 300;
const REST_AFTER = 20_000;
/** How much one pixel of the wheel zooms, and one of two fingers. */
const PER_WHEEL = 0.0028;
const PER_PINCH = 0.012;
/** As long as events follow each other this closely, it is the same movement. */
const ARRIVAL = 250;
/** Small cards have a longer way to the window, the hand should not have to travel longer for it. */
const USUAL_WAY = 1.5;
const BLOOM: Record<MapNode['kind'], { w: number; h: number }> = { session: { w: 350, h: 310 }, project: { w: 320, h: 262 }, folder: { w: 300, h: 270 }, note: { w: 340, h: 210 }, task: { w: 340, h: 190 }, tool: { w: 360, h: 460 } };

/** The map: arranges, moves, enlarges under the lens and draws the connections. */
export class MapEngine {
    private readonly camera = new MapCamera();
    private graph: Graph = { nodes: [], byId: new Map(), edges: [], neighbors: new Map(), openTasks: 0, places: NO_PLACES };
    private options: MapOptions = getOptions();
    private arrangement: Arrangement = { targets: new Map(), labels: [], rings: [], columns: [] };
    private readonly items = new Map<string, Item>();
    private labels: Label[] = [];
    private readonly painter: Painter;
    private readonly lens: Lens = { x: 0, y: 0, radius: 170, strength: 0 };
    private pointer: { x: number; y: number } | undefined;
    private movedAt = 0;
    private focused: string | undefined;
    private focusedAt = 0;
    private seen: string | undefined;
    private readonly passed = new Map<string, string>();
    private readonly drag: MapDrag;
    private scroll = 0;
    private frame = 0;
    /** What was last said about the sessions, and how they lay when the hand came. */
    private fresh: Graph | undefined;
    private kept: { places: Places; open: MapNode[] } | undefined;
    private hub = '';
    private soft = 0;
    private readonly bornAt = performance.now();
    private catching: ReturnType<typeof setTimeout> | undefined;
    /** The frame before asked for this one. */
    private isRunning = false;
    private last = 0;
    private hasArrived = false;
    private arrivedAt = -Infinity;
    private staged: Map<string, Staged> | undefined;
    private readonly window: HeldWindow;
    private readonly travel = new Travel();
    private readonly gesture = new WheelGesture();
    private readonly surfaces: MapSurfaces;
    private readonly hooks: Hooks;
    private readonly stop = new AbortController();

    constructor(surfaces: MapSurfaces, hooks: Hooks) {
        this.surfaces = surfaces;
        this.hooks = hooks;
        const { box } = surfaces;
        this.painter = new Painter(surfaces);
        this.drag = new MapDrag({ box, hooks, scene: () => this.scene, scrollTo: (scroll) => this.scrollTo(scroll), onClick: (id) => this.press(id) });
        this.window = new HeldWindow({ camera: this.camera, hooks, itemOf: (id) => this.items.get(id), isTable: () => this.arrangement.table !== undefined, request: () => this.request() });
        const { signal } = this.stop;
        signal.addEventListener('abort', onInSight(() => this.request()));
        box.addEventListener('wheel', (event) => this.onWheel(event), { passive: false, signal });
        box.addEventListener('pointerdown', (event) => this.onDown(event), { signal });
        box.addEventListener('pointerleave', () => this.point(undefined), { signal });
        addEventListener('pointermove', (event) => this.onMove(event), { signal });
        addEventListener('pointerup', () => this.onUp(), { signal });
        box.addEventListener(
            'contextmenu',
            (event) => {
                const item = this.itemAt(event.target);
                if (item) this.hooks.onMenu(item.node, event.clientX, event.clientY);
            },
            { signal },
        );
        box.addEventListener(
            'focusin',
            (event) => {
                const item = this.itemAt(event.target);
                if (item && event.target instanceof Element && event.target.matches(':focus-visible')) this.focus(item.id);
            },
            { signal },
        );
    }

    dispose(): void {
        this.stop.abort();
        this.travel.end();
        clearTimeout(this.catching);
        cancelAnimationFrame(this.frame);
    }

    resize(width: number, height: number): void {
        const { camera } = this;
        const { share, isReturning } = this.window;
        const isArriving = camera.goal !== undefined && camera.arriving === this.window.id;
        camera.size = { width, height };
        this.painter.resize(camera.size);
        camera.world = worldSize(this.options, camera.size);
        camera.goal = undefined;
        camera.spot = camera.home;
        this.rearrange(true);
        this.window.settleIn(share);
        // A window on its way must not stop halfway.
        const { item, id } = this.window;
        if (!item || this.window.isAsleep) return;
        if (isReturning) camera.go(camera.homeFor(item.world));
        else if (isArriving) {
            camera.go(camera.fitting(item.world, 1));
            camera.arriving = id;
        }
    }

    setGraph(graph: Graph): void {
        const { targets, table } = this.arrangement;
        this.fresh = graph;
        this.graph = this.isResting ? this.asBefore(graph) : graph;
        if (this.graph === graph) {
            this.kept = undefined;
            this.passOn(graph.places.heirs);
        }
        this.rearrange(false);
        if (!table && !isStill()) this.setOff(targets);
        this.settleMoved();
    }

    /** After `/clear` a session goes on under a new id. Its card, its place and an open window stay as they are. */
    private passOn(heirs: Graph['places']['heirs']): void {
        for (const [from, to] of heirs ?? []) {
            if (this.passed.get(from) === to) continue;
            this.passed.set(from, to);
            const item = this.items.get(from);
            if (item && !this.items.has(to)) {
                this.items.delete(from);
                item.id = to;
                this.items.set(to, item);
            }
            if (this.focused === from) this.focused = to;
            if (this.seen === from) this.seen = to;
            if (this.hub === from) this.hub = to;
            if (this.camera.arriving === from) this.camera.arriving = to;
            if (this.window.id === from) this.window.rename(to);
            const { moved, hub } = this.options;
            const next = { moved: passOn(moved, from, to), hub: hub === from ? to : hub };
            if (next.moved === moved && next.hub === hub) continue;
            this.options = { ...this.options, ...next };
            this.hooks.onPass(next);
        }
    }

    /** The open window shows another session, without having been opened anew. */
    keep(id: string): void {
        if (!this.window.isOpen || this.window.id === id) return;
        this.window.rename(id);
        this.seen = id;
        this.request();
    }

    /** Center of the orbit. What it was at first stays it, otherwise every step of a session could turn everything around. */
    private get center(): string {
        const { hub } = this.options;
        if (hub) return hub;
        if (!this.graph.byId.has(this.hub)) this.hub = defaultHub(this.graph);
        return this.hub;
    }

    /** The hand is on the sessions, with the mouse or the arrow keys. Then none of them may slip away from under it. */
    private get isResting(): boolean {
        // At the start everything still has to find its place.
        // Behind another program the mouse stays where it was last, nobody is holding on to anything there.
        if (!isInSight() || this.isYoung || this.arrangement.table || this.window.isOpen || this.isGuided) return false;
        if (this.focused && this.items.get(this.focused)?.node.kind === 'session') return true;
        const { pointer } = this;
        return pointer !== undefined && [...this.items.values()].some(({ node, isShown, base }) => node.kind === 'session' && isShown && distanceTo(base, pointer.x, pointer.y) < BESIDE);
    }

    /** The same sessions on the same places as when the hand came, only with their new content. */
    private asBefore(graph: Graph): Graph {
        this.kept ??= { places: this.graph.places, open: this.graph.nodes.filter((node) => node.kind === 'session' && node.isOpen) };
        const { places, open } = this.kept;
        const gone = open.filter(({ id }) => !graph.byId.has(id));
        const staying = new Set(open.map(({ id }) => id));
        // A new one would make all cards lower, it can wait until the hand is gone.
        const nodes = [...graph.nodes.filter((node) => node.kind !== 'session' || !node.isOpen || staying.has(node.id)), ...gone];
        return { ...graph, nodes, byId: new Map(nodes.map((node) => [node.id, node])), places: { ...places, staying } };
    }

    private get isYoung(): boolean {
        return performance.now() - this.bornAt < YOUNG;
    }

    /** Cards used to be remembered by how far they were moved. That is turned into their place once, from then on they stay there. */
    private settleMoved(): void {
        if (this.isYoung || this.options.layout !== 'map' || this.kept) return;
        const { width, height } = this.camera.world;
        for (const [id, { isPlace }] of Object.entries(this.options.moved)) {
            const rect = isPlace ? undefined : this.arrangement.targets.get(id)?.rect;
            if (rect) this.hooks.onMove(id, { x: rect.x / width, y: rect.y / height, isPlace: true });
        }
    }

    /** The hand has left: what has been waiting is made up for. */
    private catchUp(): void {
        if (!this.kept || this.catching || this.isResting) return;
        this.catching = setTimeout(() => {
            this.catching = undefined;
            if (this.kept && this.fresh && !this.isResting) this.setGraph(this.fresh);
        }, LEFT_FOR);
    }

    /** Cards that changed places are carried over the others. Everything else, such as another view, simply glides. */
    private setOff(before: Arrangement['targets']): void {
        const { targets } = this.arrangement;
        const kindOf = (id: string) => this.items.get(id)?.node.kind;
        const movers = [...targets].flatMap(([id, { rect: goal }]) => {
            const [item, old] = [this.items.get(id), before.get(id)?.rect];
            const isMoved = item && old && !item.card.isFresh && item !== this.drag.item && Math.hypot(goal.x - old.x, goal.y - old.y) >= 1;
            return isMoved ? [{ item, goal }] : [];
        });
        for (const [kind, group] of Map.groupBy(movers, ({ item }) => item.node.kind)) {
            const lifted = carried([...before.keys()].filter((id) => kindOf(id) === kind), [...targets.keys()].filter((id) => kindOf(id) === kind));
            setOff(group.map((mover) => ({ ...mover, isCarried: lifted.has(mover.item.id) })));
        }
    }

    setOptions(options: MapOptions): void {
        const before = this.options;
        this.options = options;
        if (before.layout !== options.layout || before.filter !== options.filter || before.sort !== options.sort) for (const item of this.items.values()) halt(item);
        if (before.layout !== options.layout) {
            this.camera.world = worldSize(options, this.camera.size);
            this.scroll = 0;
            this.focus(undefined);
            sounds.playLayoutMorph();
            if (this.camera.spot.z !== 1) this.go(this.camera.home);
            else this.camera.spot = this.camera.home;
        }
        if (before.filter !== options.filter || before.table !== options.table || before.sort !== options.sort) this.scroll = 0;
        this.rearrange(false);
    }

    retheme(): void {
        this.painter.retheme();
        this.request();
    }

    /** A window is open. If it did not come by zooming, the camera stands in front of it at once. */
    hold(id: string): void {
        this.seen = id;
        // The head of the window is there only now, title and sign can set out for it.
        if (this.window.id === id) return this.window.isWaiting || this.window.isReturning ? this.grow(id) : this.setOut();
        const isArriving = this.camera.goal !== undefined && this.camera.arriving === id;
        const wasOpen = this.window.isOpen;
        const isGrowing = (!wasOpen || this.window.isReturning) && !this.isYoung && !isStill();
        this.window.take(id, isGrowing);
        this.point(undefined);
        // Otherwise the camera still stands in front of the previous window.
        if (isGrowing) this.grow(id);
        else if (wasOpen && !this.items.has(id)) this.go(this.camera.home);
        else if (!isArriving) this.window.settleIn();
        this.request();
    }

    /** From the card to the window, or on from wherever it is on its way back. */
    private grow(id: string): void {
        const item = this.items.get(id);
        this.window.setOff();
        this.soft = SOFT_FRAMES;
        if (item && this.window.item) {
            this.camera.go(this.camera.fitting(item.world, 1));
            this.camera.arriving = id;
        }
        this.window.stage(0);
        this.setOut();
    }

    /** Title and sign of a session set out for the other end. */
    private setOut(): void {
        const item = this.items.get(this.window.id ?? '');
        if (!item || item.node.kind !== 'session' || this.travel.isOf(item.card.element) || isStill()) return;
        const { camera } = this;
        const isTable = this.arrangement.table !== undefined;
        if (!isTable && !this.window.item) return;
        if (isTable && (item.base.y < 0 || item.base.y > camera.size.height)) return;
        const anchors = anchorsAt(item.card.element, isTable ? item.base.w : item.world.w, isTable ? item.base.h : item.world.h);
        if (anchors) this.travel.begin(item.card.element, anchors);
        this.travelled(item);
    }

    /** How far they have come follows from how large the card is, so that turning back is only another direction. */
    private travelled(item: Item | undefined): void {
        if (!this.travel.isOn) return;
        // Another card is in front now, or this one has vanished.
        if (!item || !this.travel.isOf(item.card.element)) return this.travel.end();
        const { camera } = this;
        const home = item.world.w / camera.size.width;
        const share = this.arrangement.table ? this.window.grown : Math.log(camera.shareOf(item.world) / home) / Math.log(1 / home);
        const box = this.surfaces.box.getBoundingClientRect();
        const corner = this.arrangement.table ? item.base : toScreen(camera.view, item.world.x, item.world.y);
        this.travel.move(share, { x: box.left + corner.x, y: box.top + corner.y });
        if (this.window.isAsleep || (!this.window.isOpen && (share < 0.02 || camera.goal === undefined))) this.travel.end();
    }

    /** The window is closed, no matter how. */
    release(): void {
        if (!this.window.isOpen) return;
        this.window.drop();
        this.goHome();
    }

    /** Zooms the open window with the fingers or the mouse wheel. */
    zoomWindow(event: WheelEvent): void {
        this.window.zoom(this.stepOf(event, this.window.item));
    }

    private stepOf(event: WheelEvent, item: Item | undefined): number {
        const way = item && event.isTrusted ? Math.log(this.camera.size.width / item.world.w) / USUAL_WAY : 1;
        return -zoomDelta(event) * (event.ctrlKey ? PER_PINCH : PER_WHEEL) * Math.min(1.8, Math.max(1, way));
    }

    /** One step back: first from the window to its surroundings, then to the whole map. */
    stepOut(): void {
        if (this.window.isOpen) this.window.shrink(false);
        else this.zoomBy(1 / 1.9);
    }

    /** One step in, to what is or was last in view. */
    stepIn(): void {
        const item = this.items.get(this.focused ?? this.seen ?? '');
        if (this.window.isOpen || !item) return;
        const share = this.camera.shareOf(item.world);
        if (share * 1.9 > AROUND || this.arrangement.table) this.flyTo(item.id);
        else this.go({ ...centerOf(item.world), z: this.camera.spot.z * 1.9 });
    }

    /** All the way back to the overview, the window shrinks onto its card. */
    leave(): void {
        if (this.window.isOpen) {
            this.window.shrink(true);
            this.setOut();
        }
        else this.goHome();
    }

    /** What was last in view; the orbit starts with it. */
    get lastSeen(): string | undefined {
        return this.seen;
    }

    flyTo(id: string): void {
        const item = this.items.get(id);
        if (!item) return;
        sounds.playPanelDock(true);
        const { view } = item.node;
        this.focus(undefined);
        if (this.arrangement.table) return void (view && this.hooks.onOpen(item.node));
        if (view) {
            // The window is there at once, so that one can type while it still grows.
            if (this.window.id === id || isStill()) {
                if (this.window.id !== id) this.window.take(id, true);
                this.grow(id);
                this.hooks.onOpen(item.node);
                return this.request();
            }
            this.window.take(id, true);
            this.window.stage(0);
            this.hooks.onOpen(item.node);
            // `hold` lets it grow as soon as it is there. If nothing has opened, the map must not wait for it.
            setTimeout(() => this.window.isWaiting && this.window.id === id && this.release(), OPENS_WITHIN);
            return this.request();
        }
        this.go(this.camera.fitting(item.world, 0.92, true));
        this.camera.arriving = view ? id : undefined;
    }

    /** For the intro: the cards of the overview and where they lie in the window. */
    get introCards(): IntroCard[] {
        const box = this.surfaces.box.getBoundingClientRect();
        return [...this.items.values()]
            .filter((item) => !item.parent)
            .map(({ id, node, base, isShown }) => ({
                id,
                kind: node.kind,
                title: node.content.title,
                rect: { x: base.x + box.left, y: base.y + box.top, w: base.w, h: base.h },
                isInView: isShown,
                isWaiting: isWaiting(node),
                isQuiet: node.kind === 'tool' || (node.kind === 'session' && node.state === 'ended'),
            }));
    }

    /** For the intro: puts the cards somewhere else for now, in window pixels. */
    stage(places: Map<string, Staged> | undefined): void {
        const box = this.surfaces.box.getBoundingClientRect();
        this.staged = places && new Map([...places].map(([id, place]) => [id, { ...place, x: place.x - box.left, y: place.y - box.top }]));
        this.request();
    }

    goHome(): void {
        this.scroll = 0;
        this.camera.toStart();
        this.go(this.camera.home);
    }

    zoomTo(zoom: number): void {
        if (this.arrangement.table) return;
        const base = this.camera.goal ?? this.camera.spot;
        const z = Math.max(this.leastZoom, zoom);
        zoomSound(z);
        this.go(this.camera.inside({ ...base, z }));
    }

    zoomBy(factor: number): void {
        this.zoomTo((this.camera.goal ?? this.camera.spot).z * factor);
    }

    private get leastZoom(): number {
        return Math.min(MIN_ZOOM, this.camera.widest);
    }

    private rearrange(isInstant: boolean): void {
        this.arrangement = arrange(this.graph, { ...this.options, hub: this.center }, this.camera.world);
        for (const [id, item] of this.items) {
            const node = this.graph.byId.get(id);
            const target = this.arrangement.targets.get(id);
            if (!node || !target) {
                item.card.remove();
                this.items.delete(id);
                if (this.focused === id) this.focus(undefined);
                continue;
            }
            item.node = node;
            item.card.update(node);
        }
        for (const [id, target] of this.arrangement.targets) {
            const node = this.graph.byId.get(id);
            if (!node) continue;
            const item = this.items.get(id) ?? this.add(node, target.rect);
            if (isInstant) {
                halt(item);
                item.world = { ...target.rect };
            }
            delete item.parent;
            if (target.parent) item.parent = target.parent;
            item.row = target.row ?? 0;
            item.score = target.score ?? 0;
        }
        this.scrollTo(this.scroll);
        this.relabel();
        this.request();
    }

    private relabel(): void {
        const before = this.labels;
        this.labels = this.arrangement.labels.map(({ text, x, y, action }, index) => {
            const tag = action ? 'BUTTON' : 'DIV';
            const old = before[index]?.element;
            // The state changes about every second, a new element would lose focus and a click in progress.
            const element = old?.tagName === tag ? old : action ? this.heading() : document.createElement('div');
            element.classList.add('label');
            if (element.textContent !== text) element.textContent = text;
            if (action) this.assign(element, action);
            if (element !== old) this.surfaces.labels.append(element);
            return { x, y, element };
        });
        for (const { element } of before) if (!this.labels.some((label) => label.element === element)) element.remove();
    }

    /** An element is used again for another label, so what it does is only decided on the click. */
    private assign(button: HTMLElement, action: NonNullable<Arrangement['labels'][number]['action']>): void {
        if (button.dataset.action === action) return;
        button.dataset.action = action;
        button.title = action === 'tasks' ? t.map.orderAndFilter : t.map.opensGithub;
        if (action === 'tasks') button.setAttribute('aria-haspopup', 'menu');
        else button.removeAttribute('aria-haspopup');
    }

    private heading(): HTMLElement {
        const button = document.createElement('button');
        button.type = 'button';
        button.addEventListener('click', () => {
            if (button.dataset.action === 'github') return this.hooks.onGitHub();
            const { left, bottom } = button.getBoundingClientRect();
            this.hooks.onHeading(left, bottom + 4);
        });
        return button;
    }

    private add(node: MapNode, rect: Rect): Item {
        const item: Item = { id: node.id, node, card: new Card(node), world: { ...rect }, base: { ...rect }, bloom: BLOOM[node.kind], attention: 0, w: rect.w, h: rect.h, vx: 0, vy: 0, lift: 0, dx: 0, dy: 0, row: 0, score: 0, mass: 0, isShown: false };
        this.items.set(node.id, item);
        return item;
    }

    private go(goal: CameraSpot): void {
        this.camera.go(goal);
        this.request();
    }

    private request(): void {
        if (this.frame || (this.window.isAsleep && !this.camera.goal)) return;
        this.frame = requestAnimationFrame((now) => {
            this.tick(now);
            this.isRunning = this.frame !== 0;
        });
    }

    private tick(now: number): void {
        this.frame = 0;
        const gap = (now - this.last) / 1000;
        // After a rest the time in between does not count, otherwise everything would begin with a leap.
        // The first pictures of a window take longer to draw, it must not catch up on that with a leap.
        const longest = this.soft > 0 ? 0.02 : 0.05;
        const seconds = this.isRunning && gap > 0 ? Math.min(longest, gap) : 0.016;
        if (this.soft > 0) this.soft--;
        this.last = now;
        const isCalm = isStill();
        this.catchUp();
        // Without movement the flight is over after one step and the destination forgotten afterwards.
        const { arriving } = this.camera;
        const isFlying = this.camera.fly(seconds, isCalm);
        this.enter(arriving);
        const isSettling = settle(this.scene, { scroll: this.scroll, seconds, isCalm, dragged: this.drag.item });
        const isTouring = this.tour(now);
        const isLooking = this.look(seconds);
        const travelling = this.window.id ?? this.seen ?? '';
        const isStaging = this.window.stage(isCalm ? 1 : seconds);
        this.travelled(this.items.get(travelling));
        this.hear(this.painter.paint(this.scene, now));
        this.hooks.onZoom(this.camera.spot.z);
        if (!this.window.isOpen && !this.camera.goal) this.camera.rest();
        // The pulses only keep running for a while, then the computer may rest.
        const isAlive = isInSight() && this.focused !== undefined && now - this.movedAt < REST_AFTER;
        if (isFlying || isSettling || isLooking || isTouring || isStaging || (isAlive && !this.window.isOpen)) this.request();
    }

    /** If the card is large enough when flying to it, the window takes over and keeps growing with it. */
    private enter(arriving: string | undefined): void {
        const item = arriving && !this.window.isOpen ? this.items.get(arriving) : undefined;
        if (!item || !this.window.isBigEnough(this.camera.shareOf(item.world))) return;
        this.focus(undefined);
        this.window.take(item.id);
        this.hooks.onOpen(item.node);
    }

    /** The autopilot is leading instead of the mouse. */
    private get isGuided(): boolean {
        return this.options.autopilot && !(this.pointer && performance.now() - this.movedAt < TOUR_PAUSE);
    }

    private get tourStops(): Item[] {
        const nodes = [...this.items.values()].filter((item) => item.node.kind !== 'folder' && item.node.kind !== 'tool' && item.isShown).map((item) => item.node);
        const waiting = nodes.filter(isWaiting);
        const rest = sorted(nodes.filter((node) => !isWaiting(node) && (this.arrangement.table || node.kind !== 'note')), this.options.layout === 'map' ? 'recent' : this.options.sort);
        return [...waiting, ...rest].slice(0, 12).flatMap((node) => this.items.get(node.id) ?? []);
    }

    /** The autopilot tours everything important as long as nobody moves the mouse. */
    private tour(now: number): boolean {
        if (!isInSight() || !this.options.autopilot || this.window.isOpen || this.camera.isTravelling) return false;
        if (now - this.movedAt < TOUR_PAUSE && this.pointer) return true;
        const stops = this.tourStops;
        const stop = stops[Math.floor(now / TOUR_STEP) % Math.max(1, stops.length)];
        if (stop) this.focus(stop.id);
        return true;
    }

    private look(seconds: number): boolean {
        const { lens, options } = this;
        const focusedItem = this.focused ? this.items.get(this.focused) : undefined;
        const isTouring = this.isGuided;
        const spot = isTouring || !this.pointer ? focusedItem && { x: focusedItem.base.x + focusedItem.base.w / 2, y: focusedItem.base.y + focusedItem.base.h / 2 } : this.pointer;
        const pull = isTouring ? approach(5, seconds) : 1;
        if (spot) [lens.x, lens.y] = [lens.x + (spot.x - lens.x) * pull, lens.y + (spot.y - lens.y) * pull];
        lens.radius = options.aperture * (this.camera.size.width > 2200 ? 1.35 : 1);
        const wanted = options.lens && spot && !this.drag.isActive && !this.camera.isTravelling && !this.window.isOpen ? 1 : 0;
        const before = lens.strength;
        lens.strength += (wanted - lens.strength) * approach(16, seconds);
        if (Math.abs(wanted - lens.strength) < 0.004) lens.strength = wanted;
        return spread(this.scene, seconds) || before !== lens.strength || (isTouring && !!spot);
    }

    private get scene(): Scene {
        const { items, labels, graph, options, arrangement, camera, lens, focused, focusedAt, staged } = this;
        return { items, labels, graph, options, arrangement, camera, lens, focused, focusedAt, staged };
    }

    /** The current has arrived at the connected cards, which is heard once per view. */
    private hear({ wires, wave, strength }: Current): void {
        if (this.hasArrived || wave < 0.94 || strength < 0.02) return;
        this.hasArrived = true;
        for (const wire of wires) if (wire.direction === 'out') sounds.playCapacitiveArrival(null, panFor(wire.to.x, this.camera.size.width), this.isGuided);
    }

    private itemAt(target: EventTarget | null): Item | undefined {
        const element = target instanceof Element ? target.closest<HTMLElement>('.card') : null;
        return element?.dataset.id ? this.items.get(element.dataset.id) : undefined;
    }

    private focus(id: string | undefined): void {
        if (id === this.focused) return;
        this.focused = id;
        this.focusedAt = performance.now();
        this.hasArrived = false;
        const item = id ? this.items.get(id) : undefined;
        if (item) {
            this.seen = item.id;
            const pan = panFor(item.base.x + item.base.w / 2, this.camera.size.width);
            const outgoing = this.graph.edges.filter((edge) => edge.from === item.id).length;
            sounds.playFocusLock(item, pan, this.isGuided);
            sounds.playElectricSurge(item, outgoing, (this.graph.neighbors.get(item.id)?.size ?? 0) - outgoing, pan, this.isGuided);
        }
        this.hooks.onFocus(id ? this.items.get(id)?.node : undefined);
        this.request();
    }

    /** Someone is typing or choosing in a widget, then it stays large even if the mouse is gone. */
    private get isFilling(): boolean {
        const item = this.focused ? this.items.get(this.focused) : undefined;
        const { activeElement } = document;
        return item?.node.kind === 'tool' && activeElement !== null && activeElement.matches('input, select, textarea') && item.card.element.contains(activeElement);
    }

    private point(event: PointerEvent | undefined): void {
        if (this.isFilling) return;
        if (!event) {
            this.pointer = undefined;
            if (!this.options.autopilot) this.focus(undefined);
            this.request();
            return;
        }
        const box = this.surfaces.box.getBoundingClientRect();
        this.pointer = { x: event.clientX - box.left, y: event.clientY - box.top };
        this.movedAt = performance.now();
        const current = this.focused ? this.items.get(this.focused) : undefined;
        const { x, y } = this.pointer;
        // As long as the mouse is on the bloomed card it stays in view, otherwise it flickers at the edges.
        if (current?.isShown) {
            const rect = screenRect(current);
            if (x >= rect.x - 3 && x <= rect.x + rect.w + 3 && y >= rect.y - 3 && y <= rect.y + rect.h + 3) return this.request();
        }
        const item = this.itemAt(event.target);
        this.focus(item && isOpenFolder(item) ? undefined : item?.id);
        this.request();
    }

    /** With the arrow keys to the next card in this direction; it moves into view. */
    walk(dx: number, dy: number): void {
        const items = [...this.items.values()].filter((item) => (this.arrangement.table ? true : item.isShown) && !isOpenFolder(item));
        const from = this.items.get(this.focused ?? this.seen ?? '');
        this.pointer = undefined;
        this.movedAt = performance.now();
        const next = from && items.includes(from) ? neighborOf(from, items, dx, dy, this.arrangement.table !== undefined) : [...items].sort((a, b) => a.base.y - b.base.y || a.base.x - b.base.x)[0];
        if (!next) return;
        this.focus(next.id);
        this.reveal(next);
    }

    private reveal({ row, base, world }: Item): void {
        if (this.arrangement.table) {
            const top = row * (ROW + ROW_GAP);
            const room = this.camera.size.height - TABLE_HEAD - ROW_BLOOM - ROW * 3;
            this.scroll = Math.min(this.furthest, Math.max(top - room, Math.min(this.scroll, Math.max(0, top - ROW * 2)), 0));
        } else if (base.x < 0 || base.y < 0 || base.x + base.w > this.camera.size.width || base.y + base.h > this.camera.size.height) this.go({ ...centerOf(world), z: this.camera.spot.z });
        this.request();
    }

    /** Opens what is in view. */
    openFocused(): void {
        if (this.focused) this.press(this.focused);
    }

    private press(id: string): void {
        const pressed = this.items.get(id);
        if (pressed?.node.kind === 'tool' && pressed.w >= READABLE) return;
        if (this.options.layout === 'map' && pressed?.node.task) return this.hooks.onGitHub(id);
        // In the orbit the first click brings something to the center, the second opens it.
        if (this.options.layout === 'orbit' && id !== this.center) {
            const item = this.items.get(id);
            sounds.playSunburstRecenter(item ?? null, item ? panFor(item.base.x, this.camera.size.width) : 0);
            this.focus(undefined);
            this.hooks.onHub(id);
        } else this.flyTo(id);
    }

    /** How far the table can be scrolled, with room for the unfolded row. */
    private get furthest(): number {
        return Math.max(0, (this.arrangement.table?.height ?? 0) + ROW_BLOOM * 0.4 - this.camera.size.height);
    }

    private scrollTo(scroll: number): void {
        this.scroll = Math.min(this.furthest, Math.max(0, scroll));
    }

    private onWheel(event: WheelEvent): void {
        const isSideways = Math.abs(event.deltaX) > Math.abs(event.deltaY) && !event.ctrlKey && !event.metaKey;
        if (isSideways && this.options.layout === 'map' && !this.window.isOpen) {
            event.preventDefault();
            this.movedAt = performance.now();
            this.camera.slide(event.deltaX);
            return this.request();
        }
        const list = this.itemAt(event.target)?.node.kind === 'tool' ? scrollerOf(event.target, 'y', this.surfaces.box) : undefined;
        const isScroll = this.gesture.next(performance.now(), { hasKey: event.ctrlKey || event.metaKey, isOverList: list !== undefined }) === 'scroll';
        if (isScroll && list) return;
        event.preventDefault();
        if (isScroll) return;
        this.movedAt = performance.now();
        if (this.arrangement.table) {
            this.scrollTo(this.scroll + event.deltaY);
            return this.request();
        }
        if (this.window.isOpen) return this.zoomWindow(event);
        const { camera } = this;
        const { aim } = camera;
        const box = this.surfaces.box.getBoundingClientRect();
        const [px, py] = [event.clientX - box.left - camera.size.width / 2, event.clientY - box.top - camera.size.height / 2];
        const target = this.itemAt(event.target);
        // Between two cards there would otherwise never be one, the zoom would run endlessly into nothing.
        const item = target && !isOpenFolder(target) ? target : closestTo(aim.x + px / aim.z, aim.y + py / aim.z, this.items.values());
        const step = this.stepOf(event, item);
        const z = Math.max(this.leastZoom, aim.z * Math.exp(step));
        const now = performance.now();
        // Whoever zooms out arrives at the overview and only gets further with a new movement.
        if (step < 0 && (aim.z > 1 || now - this.arrivedAt < ARRIVAL)) {
            this.arrivedAt = now;
            camera.follow(camera.towards(camera.home, Math.max(1, z)));
        }
        else camera.follow(camera.inside({ x: aim.x + px * (1 / aim.z - 1 / z), y: aim.y + py * (1 / aim.z - 1 / z), z }), step > 0 && item?.node.view ? item.id : undefined);
        zoomSound(z);
        this.request();
    }

    private onDown(event: PointerEvent): void {
        if (event.button > 1) return;
        // A button in a widget should click and not drag or open the card.
        if (event.button === 0 && !event.altKey && isControl(event.target)) return;
        // Chromium would otherwise scroll itself with the middle button pressed.
        if (event.button === 1) event.preventDefault();
        // A window on its way must not stop halfway.
        if (!this.window.isOpen) this.camera.goal = undefined;
        const target = this.itemAt(event.target);
        // Widgets never lie freely, dragged by the title they only swap their place.
        const isMove = event.button === 0 && (event.altKey || (target?.node.kind === 'tool' && isWidgetHandle(event.target)));
        this.drag.begin(event, target, isMove, this.scroll);
    }

    private onMove(event: PointerEvent): void {
        // If the button is released outside the window, the event for it is missing.
        if (this.drag.isActive && event.buttons === 0) this.onUp();
        if (this.drag.isActive) {
            if (this.drag.move(event, this.window.isOpen)) this.request();
        } else if (!this.window.isOpen && event.target instanceof Node && this.surfaces.box.contains(event.target)) this.point(event);
    }

    private onUp(): void {
        if (this.drag.end()) this.request();
    }
}
