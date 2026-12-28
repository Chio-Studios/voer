import { isWaiting, openFirst, sorted, type Graph, type MapNode } from './graph.ts';
import { sortsFor, type MapOptions } from './options.ts';
import { inOrder, seated } from './places.ts';
import { t } from '../../texts/index.ts';

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Target {
    rect: Rect;
    parent?: string;
    /** Place in the table, from 0. */
    row?: number;
    /** 0 to 1, length of the bar in the table. */
    score?: number;
}

export interface Label {
    text: string;
    x: number;
    y: number;
    /** `tasks` opens a menu, `github` everything that is open. */
    action?: 'tasks' | 'github';
}

export interface Ring {
    rx: number;
    ry: number;
}

export interface TableFrame {
    left: number;
    cardLeft: number;
    cardWidth: number;
    right: number;
    rail: number;
    top: number;
    height: number;
    sortName: string;
}

export interface Arrangement {
    targets: Map<string, Target>;
    labels: Label[];
    rings: Ring[];
    /** Center lines of the columns in the grid. */
    columns: number[];
    table?: TableFrame;
}

export interface Size {
    width: number;
    height: number;
}

export const ROW = 24;
export const ROW_GAP = 4;
export const TABLE_HEAD = 34;
const TOP = 0.075;
const MAX_SESSIONS = 18;
const MAX_TASKS = 24;
const TASK_WIDTH = 230;
/** Room for the button below the tasks. */
const ALL_TASKS_LINE = 34;
/** Share of the rows in the grid that issues and PRs get at most as long as there are sessions. */
const TASK_ROWS = 0.4;
/** Sessions get the same room whatever else is shown, so that their cards never change size because of it. */
const SESSIONS = { from: 0.012, pitch: 0.14, least: 380, most: 470, share: 0.46, columns: 2, height: 244, room: 0.86, line: 24 };
type Zone = readonly [from: number, to: number];
type Area = 'projects' | 'tasks' | 'tools' | 'notes';
/** How the rest is divided, and from which width on cards would only become larger than they need to be. */
const AREAS: Record<Area, { weight: number; most: number }> = { projects: { weight: 1.2, most: 980 }, tasks: { weight: 0.66, most: 640 }, tools: { weight: 1.4, most: 1500 }, notes: { weight: 0.8, most: 1100 } };
const BETWEEN = 0.018;
const END = 0.99;

export function sessionColumns(width: number): { x: number; pitch: number; columns: number } {
    const pitch = Math.min(width * 0.42, SESSIONS.most, Math.max(SESSIONS.least, width * SESSIONS.pitch));
    return { x: width * SESSIONS.from, pitch, columns: pitch * SESSIONS.columns <= width * SESSIONS.share ? SESSIONS.columns : 1 };
}

/** What is shown shares the room beside the sessions. If something reaches its largest width, the others get what it leaves. */
export function areasFor(shown: Area[], width: number): Record<Area, Zone> {
    const { x, pitch, columns } = sessionColumns(width);
    const between = width * BETWEEN;
    const start = x + pitch * columns + between * 0.6;
    const sizes = new Map<Area, number>();
    let left = width * END - start - between * Math.max(0, shown.length - 1);
    for (let open = shown; open.length > 0; ) {
        const unit = left / open.reduce((sum, area) => sum + AREAS[area].weight, 0);
        const full = open.filter((area) => AREAS[area].weight * unit > AREAS[area].most);
        for (const area of full.length > 0 ? full : open) {
            const size = full.length > 0 ? AREAS[area].most : AREAS[area].weight * unit;
            sizes.set(area, size);
            left -= size;
        }
        open = full.length > 0 ? open.filter((area) => !sizes.has(area)) : [];
    }
    let at = start;
    const zone = (area: Area): Zone => {
        const size = sizes.get(area);
        if (size === undefined) return [0, 0];
        at += size + between;
        return [(at - size - between) / width, (at - between) / width];
    };
    return { projects: zone('projects'), tasks: zone('tasks'), tools: zone('tools'), notes: zone('notes') };
}

/** Large cards for open sessions in at most two columns, below them workers and ended ones as narrow rows. Only the size of the window and how many are open count. */
export function sessionGrid(open: number, ended: number, width: number, area: { y: number; h: number }): Rect[] {
    const { x, pitch, columns } = sessionColumns(width);
    const rows = Math.ceil(open / columns);
    const step = Math.min(SESSIONS.height, (area.h * SESSIONS.room) / Math.max(1, rows));
    const row = (index: number, y: number, high: number): Rect => ({ x: x + (index % columns) * pitch, y: y + Math.floor(index / columns) * high, w: pitch * 0.94, h: high - Math.min(GAP, high * 0.22) });
    const top = area.y + rows * step;
    const left = area.y + area.h - top;
    const lines = Math.min(ended, Math.floor(left / SESSIONS.line) * columns);
    const low = Math.min(LINE_HEIGHT, left / Math.max(1, Math.ceil(lines / columns)));
    return [...Array.from({ length: open }, (_, index) => row(index, area.y, step)), ...Array.from({ length: lines }, (_, index) => row(index, top, low))];
}

/** Below this, projects get fewer columns so that their names stay readable. */
const NARROW = 2000;
const WIDE = 2800;
const WIDE_ASPECT = 3.4;
/** Width a widget should have at least before another column is added. */
const TOOL_WIDTH = 250;
const TOOL_COLUMNS = 4;
/** With this many per column every widget stays tall enough, before that wider ones are preferred. */
const TOOLS_PER_COLUMN = 2;
const GAP = 16;
/** Desired height of large cards and narrow rows including the gap. */
const MAIN_HEIGHT = 220;
const LINE_HEIGHT = 52;
/** How much height large cards take at most as long as there is something else. */
const MAIN_SHARE = 0.62;
/** Cards become at most this much wider than necessary. */
const WIDEST = 2;
const MAX_PROJECTS = 8;
/** At this height a card shows a title over two lines and its labels, as long as there is room. */
const FULL_CARD = 138;

const empty = (): Arrangement => ({ targets: new Map(), labels: [], rings: [], columns: [] });

/** Spreads `amount` cards over an area so that they become about twice as wide as tall. */
export function grid(amount: number, area: Rect, aspect = 2.1, stagger = 0): Rect[] {
    if (amount === 0) return [];
    let columns = 1;
    while (columns < amount && area.w / columns / (area.h / Math.ceil(amount / columns)) > aspect * 1.25) columns++;
    const rows = Math.ceil(amount / columns);
    const cell = { w: area.w / columns, h: area.h / (rows + stagger) };
    const w = cell.w * 0.86;
    const h = Math.min(cell.h * 0.74, Math.max(FULL_CARD, w / (aspect * 0.8)));
    return Array.from({ length: amount }, (_, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        return { x: area.x + column * cell.w, y: area.y + (row + (columns > 1 ? (column / (columns - 1)) * stagger : 0)) * cell.h, w, h };
    });
}

/** One below the other from the top, each as tall as it needs. With many of them more columns, then they get lower. */
export function stack(amount: number, area: Rect, width: number): Rect[] {
    const columns = columnsFor(amount, area, width, LINE_HEIGHT);
    const pitch = Math.min(FULL_CARD + GAP, area.h / Math.max(1, Math.ceil(amount / columns)));
    return Array.from({ length: amount }, (_, index) => ({ x: area.x + (index % columns) * (area.w / columns), y: area.y + Math.floor(index / columns) * pitch, w: (area.w / columns) * 0.94, h: pitch - Math.min(GAP, pitch * 0.22) }));
}

function matches(options: MapOptions): (node: MapNode) => boolean {
    const words = options.filter.toLowerCase().split(/\s+/).filter(Boolean);
    return (node) => words.every((word) => node.search.includes(word));
}

interface ToolSize {
    weight: number;
    /** Height the content needs; missing until it has been measured. */
    need?: number;
}

/** If there is not enough room, small ones keep their height and only the large ones give some up. */
export function fitHeights(wants: number[], room: number): number[] {
    let left = room;
    const heights = new Map<number, number>();
    [...wants.entries()]
        .sort((a, b) => a[1] - b[1])
        .forEach(([index, want], place) => {
            const height = Math.min(want, left / (wants.length - place));
            heights.set(index, height);
            left -= height;
        });
    return wants.map((_want, index) => heights.get(index) ?? 0);
}

/** Every widget is as tall as its content. Before the first measurement they share the column by weight. */
export function toolGrid(tools: ToolSize[], area: Rect): Rect[] {
    const columns = Math.max(1, Math.min(TOOL_COLUMNS, Math.ceil(tools.length / TOOLS_PER_COLUMN), Math.floor(area.w / TOOL_WIDTH)));
    const cell = area.w / columns;
    const rects: Rect[] = [];
    for (let column = 0; column < columns; column++) {
        const own = tools.flatMap((tool, index) => (index % columns === column ? [{ ...tool, index }] : []));
        const room = area.h - GAP * own.length;
        const share = room / own.reduce((sum, { weight }) => sum + weight, 0);
        const heights = fitHeights(own.map(({ weight, need }) => need ?? weight * share), room);
        let y = area.y;
        own.forEach(({ index }, place) => {
            const h = heights[place] ?? 0;
            rects[index] = { x: area.x + column * cell, y, w: cell * 0.95, h };
            y += h + GAP;
        });
    }
    return rects;
}

/** As few columns as possible, so that cards become wide without a row getting lower than `least`. */
function columnsFor(amount: number, area: { w: number; h: number }, narrow: number, least: number): number {
    let columns = Math.max(1, Math.min(Math.max(amount, 1), Math.floor(area.w / narrow)));
    while (columns > 1 && area.w / (columns - 1) <= narrow * WIDEST && Math.ceil(amount / (columns - 1)) * least <= area.h) columns--;
    return columns;
}

/** What counts right now as large cards, below it everything else as narrow rows, which get taller with plenty of room. */
export function focusGrid(main: number, rest: number, area: Rect, { card, line }: { card: number; line: number }): Rect[] {
    const row = (index: number, columns: number, y: number, step: number, gap: number): Rect => ({ x: area.x + (index % columns) * (area.w / columns), y: y + Math.floor(index / columns) * step, w: (area.w / columns) * 0.94, h: step - Math.min(gap, step * 0.22) });
    const room = rest > 0 ? area.h * MAIN_SHARE : area.h;
    const columns = columnsFor(main, { w: area.w, h: room }, card, MAIN_HEIGHT);
    const rows = Math.ceil(main / columns);
    const pitch = rows > 0 ? Math.min(MAIN_HEIGHT * 1.35, room / rows) : 0;
    const top = area.y + rows * pitch;
    const left = area.y + area.h - top;
    const lines = columnsFor(rest, { w: area.w, h: left }, line, LINE_HEIGHT);
    const step = Math.min(LINE_HEIGHT * 1.9, left / Math.max(1, Math.ceil(rest / lines)));
    return [...Array.from({ length: main }, (_, index) => row(index, columns, area.y, pitch, GAP)), ...Array.from({ length: rest }, (_, index) => row(index, lines, top, step, GAP))];
}

/** Overview: sessions, projects, GitHub, widgets and knowledge side by side, notes lie in their folder. */
function mapView(graph: Graph, options: MapOptions, { width, height }: Size): Arrangement {
    const result = empty();
    const fits = matches(options);
    // Everything else is in the GitHub drawer. The filter of the map still finds it here.
    const tasks = graph.nodes.filter((node) => node.kind === 'task' && fits(node) && (options.filter !== '' || isWaiting(node)));
    const hasTasks = tasks.length > 0 || (options.filter === '' && graph.openTasks > 0);
    const tools = graph.nodes.filter((node) => node.kind === 'tool' && fits(node));
    const hasNotes = graph.nodes.some((node) => node.kind === 'folder');
    const zones = areasFor(['projects', ...(hasTasks ? (['tasks'] as const) : []), ...(tools.length > 0 ? (['tools'] as const) : []), ...(hasNotes ? (['notes'] as const) : [])], width);
    const zone = ([from, to]: Zone): Rect => ({ x: width * from, y: height * TOP, w: width * (to - from), h: height * (0.985 - TOP) });
    const place = (nodes: MapNode[], rects: Rect[]) =>
        nodes.forEach((node, index) => {
            const rect = rects[index];
            const moved = node.kind === 'tool' ? undefined : options.moved[node.id];
            const base = moved?.isPlace ? { x: 0, y: 0 } : rect;
            if (rect && base) result.targets.set(node.id, { rect: moved ? { ...rect, x: base.x + moved.x * width, y: base.y + moved.y * height } : rect, ...(node.parent ? { parent: node.parent } : {}) });
        });
    const { open, workers, ended } = seated(sorted(graph.nodes.filter((node) => node.kind === 'session' && fits(node)), 'recent'), graph.places);
    const old = [...workers, ...ended.slice(0, Math.max(0, MAX_SESSIONS - open.length - workers.length))];
    const spots = sessionGrid(open.length, old.length, width, { y: height * TOP, h: height * (0.985 - TOP) });
    place([...open, ...old].slice(0, spots.length), spots);
    const projects = sorted(graph.nodes.filter((node) => node.kind === 'project' && fits(node)), 'recent');
    const active = projects.filter((node) => node.isActive).slice(0, MAX_PROJECTS);
    place([...active, ...projects.filter((node) => !active.includes(node))], focusGrid(active.length, projects.length - active.length, zone(zones.projects), { card: 170, line: 110 }));
    const shownTasks = tasks.slice(0, MAX_TASKS);
    const taskArea = zone(zones.tasks);
    const taskRects = stack(shownTasks.length, { ...taskArea, h: taskArea.h - ALL_TASKS_LINE }, TASK_WIDTH);
    place(shownTasks, taskRects);
    const belowTasks = Math.max(taskArea.y, ...taskRects.map(({ y, h }) => y + h + GAP));
    place(tools, toolGrid(tools.map(({ weight = 1, need }) => ({ weight, ...(need ? { need } : {}) })), zone(zones.tools)));
    const notes = Map.groupBy(
        graph.nodes.filter((node) => node.kind === 'note' && fits(node)),
        (node) => node.parent ?? '',
    );
    const folders = sorted(graph.nodes.filter((node) => node.kind === 'folder' && notes.has(node.id)), 'messages');
    place(folders, grid(folders.length, zone(zones.notes), 1.7));
    for (const folder of folders) {
        const rect = result.targets.get(folder.id)?.rect;
        const children = notes.get(folder.id) ?? [];
        if (rect) place(children, grid(children.length, { x: rect.x + rect.w * 0.02, y: rect.y + rect.h * 0.09, w: rect.w * 0.99, h: rect.h * 0.92 }, 2));
    }
    result.labels = [
        { text: t.map.sessions2, x: width * SESSIONS.from, y: height * 0.03 },
        { text: t.map.projects, x: width * zones.projects[0], y: height * 0.03 },
        ...(hasTasks ? [{ action: 'tasks' as const, text: options.filter === '' && tasks.length > 0 ? t.map.githubNeedsYou : tasks.length > MAX_TASKS ? t.map.githubOf(MAX_TASKS, tasks.length) : 'GitHub', x: width * zones.tasks[0], y: height * 0.03 }] : []),
        ...(hasTasks && graph.openTasks > 0 ? [{ action: 'github' as const, text: t.map.viewAll(graph.openTasks), x: width * zones.tasks[0], y: belowTasks }] : []),
        ...(tools.length > 0 ? [{ text: t.map.widgets, x: width * zones.tools[0], y: height * 0.03 }] : []),
        ...(hasNotes ? [{ text: t.map.knowledge, x: width * zones.notes[0], y: height * 0.03 }] : []),
    ];
    return result;
}

const RINGS = [
    { rx: 0.19, ry: 0.23, get name() { return t.map.directlyConnected; } },
    { rx: 0.32, ry: 0.355, get name() { return t.map.oneStepAway; } },
    { rx: 0.445, ry: 0.465, get name() { return t.map.furtherAway; } },
];
const ORBIT_CARD = { w: 0.105, minW: 138, maxW: 250, h: 40, gap: 12 };

/** Places on an ellipse where cards of this size don't touch. */
export function ringPlaces(rx: number, ry: number, card: { w: number; h: number }, wanted: number): { x: number; y: number }[] {
    const steps = 720;
    const at = (step: number) => ({ x: Math.cos((step / steps) * Math.PI * 2 - Math.PI / 2) * rx, y: Math.sin((step / steps) * Math.PI * 2 - Math.PI / 2) * ry });
    const isFree = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) >= card.w + ORBIT_CARD.gap || Math.abs(a.y - b.y) >= card.h + ORBIT_CARD.gap;
    const packed = [at(0)];
    for (let step = 1; step < steps; step++) {
        const next = at(step);
        const last = packed.at(-1);
        if (last && isFree(last, next) && packed.every((place) => isFree(place, next))) packed.push(next);
    }
    if (packed.length <= wanted) return packed;
    return Array.from({ length: wanted }, (_, index) => packed[Math.floor((index * packed.length) / wanted)] ?? at(0));
}

export function hops(graph: Graph, start: string): Map<string, number> {
    const distance = new Map([[start, 0]]);
    const queue = [start];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
        const next = (distance.get(id) ?? 0) + 1;
        for (const neighbor of graph.neighbors.get(id) ?? []) {
            if (distance.has(neighbor)) continue;
            distance.set(neighbor, next);
            queue.push(neighbor);
        }
    }
    return distance;
}

export function defaultHub(graph: Graph): string {
    const projects = sorted(graph.nodes.filter((node) => node.kind === 'project'), 'recent');
    return projects.find((node) => (graph.neighbors.get(node.id)?.size ?? 0) > 1)?.id ?? projects[0]?.id ?? graph.nodes[0]?.id ?? '';
}

/** One in the center, around it what is related to it, the further away the looser. */
function orbitView(graph: Graph, options: MapOptions, { width, height }: Size): Arrangement {
    const result = empty();
    const hub = graph.byId.has(options.hub) && graph.byId.get(options.hub)?.kind !== 'folder' ? options.hub : defaultHub(graph);
    if (!hub) return result;
    const fits = matches(options);
    const distance = hops(graph, hub);
    const card = { w: Math.min(ORBIT_CARD.maxW, Math.max(ORBIT_CARD.minW, width * ORBIT_CARD.w)), h: ORBIT_CARD.h };
    const center = { x: width / 2, y: height / 2 };
    result.targets.set(hub, { rect: { x: center.x - card.w * 0.65, y: center.y - card.h * 0.9, w: card.w * 1.3, h: card.h * 1.8 } });
    const around = sorted(graph.nodes.filter((node) => distance.has(node.id) && node.id !== hub && fits(node)), 'recent');
    const { open, workers, ended } = seated(around.filter((node) => node.kind === 'session'), graph.places);
    const order = [...open, ...workers, ...ended, ...around.filter((node) => node.kind !== 'session')];
    // A note measures “latest” in links and would otherwise always be at the end, so they are mixed by kind.
    const byKind = (nodes: MapNode[]) => {
        const kinds = [...Map.groupBy(nodes, (node) => node.kind).values()];
        return Array.from({ length: Math.max(0, ...kinds.map((kind) => kind.length)) }, (_, index) => kinds.flatMap((kind) => kind[index] ?? [])).flat();
    };
    RINGS.forEach((ring, index) => {
        const members = byKind(order.filter((node) => (index === 2 ? (distance.get(node.id) ?? 0) >= 3 : distance.get(node.id) === index + 1)));
        const [rx, ry] = [ring.rx * width, ring.ry * height];
        const places = members.length ? ringPlaces(rx, ry, card, members.length) : [];
        members.slice(0, places.length).forEach((node, place) => {
            const spot = places[place];
            if (spot) result.targets.set(node.id, { rect: { x: center.x + spot.x - card.w / 2, y: center.y + spot.y - card.h / 2, ...card } });
        });
        const shown = Math.min(places.length, members.length);
        result.rings.push({ rx, ry });
        result.labels.push({ text: t.map.ring(index + 1, ring.name, shown < members.length ? t.map.of(shown, members.length) : shown), x: 24, y: 22 + index * 18 });
    });
    return result;
}

/** One column per project with sessions, below them issues and PRs; what is waiting for you is always at the top. */
function matrixView(graph: Graph, options: MapOptions, { width, height }: Size): Arrangement {
    const result = empty();
    const fits = matches(options);
    const sessions = graph.nodes.filter((node) => (node.kind === 'session' || node.kind === 'task') && node.project && fits(node));
    const byProject = Map.groupBy(sessions, (node) => node.project ?? '');
    const last = (project: string) => Math.max(...(byProject.get(project) ?? []).map((node) => node.metrics.recent));
    const open = inOrder(graph.nodes.filter((node) => node.kind === 'session' && node.isOpen && node.project && fits(node)), graph.places.order);
    // A column stays where it is, too. Those without an open session follow by what happened last.
    const column = new Map([...new Set(open.map((node) => node.project ?? ''))].map((project, index) => [project, index]));
    const placeOf = (project: string) => column.get(project) ?? Number.MAX_SAFE_INTEGER;
    const projects = [...byProject.keys()].filter((id) => graph.byId.has(id)).sort((a, b) => placeOf(a) - placeOf(b) || last(b) - last(a));
    const amount = Math.min(projects.length, Math.max(3, Math.min(10, Math.floor(width / 270))));
    if (amount === 0) return result;
    const cell = (width * 0.96) / amount;
    const card = { w: cell * 0.88, h: Math.max(44, Math.min(74, height * 0.062)) };
    const pitch = card.h + 12;
    const top = height * 0.05;
    const head = Math.max(58, card.h * 1.15);
    const rows = Math.max(1, Math.floor((height * 0.94 - top - head - 20) / pitch));
    // If there is no room for all, one where someone is asking is never missing.
    const asked = new Set(graph.places.waiting);
    const isAsked = (project: string) => (byProject.get(project) ?? []).some((node) => asked.has(node.id) || (!graph.places.staying && node.state === 'asks'));
    const chosen = new Set([...projects].sort((a, b) => Number(isAsked(b)) - Number(isAsked(a))).slice(0, amount));
    projects.filter((project) => chosen.has(project)).forEach((project, index) => {
        const x = width * 0.02 + index * cell + (cell - card.w) / 2;
        const own = sorted(byProject.get(project) ?? [], options.sort);
        // A chosen order is kept, only who asks is still at the top.
        const seats = seated(own.filter((node) => node.kind === 'session'), options.sort === 'recent' ? graph.places : { ...graph.places, order: [] });
        const waiting = [...seats.asking, ...own.filter((node) => node.kind === 'task' && isWaiting(node))];
        const [working, tasks] = [[...seats.open.slice(seats.asking.length), ...seats.workers, ...seats.ended], own.filter((node) => !isWaiting(node) && node.kind === 'task')];
        // A project with many sessions would otherwise never show its issues.
        const roomForTasks = Math.min(tasks.length, Math.max(Math.floor(rows * TASK_ROWS), rows - waiting.length - working.length));
        const first = [...waiting, ...working].slice(0, Math.max(0, rows - roomForTasks));
        const ranked = [...first, ...tasks, ...waiting.slice(first.length), ...working.slice(Math.max(0, first.length - waiting.length))];
        result.targets.set(project, { rect: { x, y: top, w: card.w, h: head } });
        ranked.slice(0, rows).forEach((node, row) => result.targets.set(node.id, { rect: { x: x + card.w * 0.03, y: top + head + 20 + row * pitch, w: card.w * 0.97, h: card.h }, row }));
        result.columns.push(x + card.w / 2);
        if (ranked.length > rows) result.labels.push({ text: t.map.andMore(ranked.length - rows), x: x + card.w * 0.03, y: top + head + 24 + rows * pitch });
    });
    return result;
}

/** A sorted list. Rank and value on the left, the connections between the rows on the right. */
function tableView(graph: Graph, options: MapOptions, { width }: Size): Arrangement {
    const result = empty();
    const ranked = sorted(graph.nodes.filter((node) => node.kind === options.table && matches(options)(node)), options.sort);
    const nodes = options.table === 'session' ? openFirst(ranked) : ranked;
    const rail = Math.round(Math.min(190, Math.max(96, width * 0.1)));
    const cardWidth = Math.round(Math.min(1180, width - rail * 2 - 56));
    const left = Math.round((width - cardWidth - rail * 2 - 20) / 2);
    const cardLeft = left + rail + 10;
    const values = nodes.map((node) => node.metrics[options.sort]);
    const [most, least] = [Math.max(...values, 1), Math.min(...values, 0)];
    const isRank = (options.sort === 'recent' && options.table !== 'note') || options.sort === 'state' || options.sort === 'name';
    nodes.forEach((node, row) => {
        const score = isRank ? 1 - row / Math.max(1, nodes.length) : (node.metrics[options.sort] - least) / Math.max(1, most - least);
        result.targets.set(node.id, { rect: { x: cardLeft, y: TABLE_HEAD + 8 + row * (ROW + ROW_GAP), w: cardWidth, h: ROW }, row, score });
    });
    result.table = { left, cardLeft, cardWidth, right: cardLeft + cardWidth + 10, rail, top: 0, height: TABLE_HEAD + 8 + nodes.length * (ROW + ROW_GAP), sortName: sortsFor(options).find(([key]) => key === options.sort)?.[1] ?? '' };
    return result;
}

/** On narrow screens the map stays divided as widely as on a wide one, it is panned sideways. */
export function worldSize({ layout }: Pick<MapOptions, 'layout'>, { width, height }: Size): Size {
    if (layout !== 'map' || width >= NARROW) return { width, height };
    return { width: Math.max(width, Math.min(WIDE, height * WIDE_ASPECT)), height };
}

const VIEWS = { map: mapView, orbit: orbitView, matrix: matrixView, table: tableView };

export function arrange(graph: Graph, options: MapOptions, size: Size): Arrangement {
    return VIEWS[options.layout](graph, options, size);
}
