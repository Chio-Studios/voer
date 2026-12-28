import { useSyncExternalStore } from 'react';
import type { SoundPack } from '../vendor/helios-audio.js';
import type { TaskFilter, TaskOrder } from '../lib/task-order.ts';
import type { Side } from '../lib/drawers.ts';
import type { NodeKind, SortKey } from './graph.ts';
import { t } from '../../texts/index.ts';

export type Layout = 'map' | 'orbit' | 'matrix' | 'table';
/** How projects, GitHub and knowledge are drawn: as folder, ticket and note, or as plain rows. */
export type Shapes = 'folders' | 'list';
export type TableKind = Exclude<NodeKind, 'folder' | 'tool'>;

export interface MapOptions {
    layout: Layout;
    sort: SortKey;
    table: TableKind;
    filter: string;
    /** Also show issues and PRs. */
    tasks: boolean;
    /** Applies to the map and to the GitHub drawer. */
    taskOrder: TaskOrder;
    taskFilter: TaskFilter;
    /** Also show automatic update PRs on the map, the drawer always does. */
    showsUpdates: boolean;
    /** Also show notes from the knowledge folder. Search always finds them. */
    notes: boolean;
    /** Also show ended sessions. */
    ended: boolean;
    /** Center of the orbit. */
    hub: string;
    lens: boolean;
    /** Radius of the lens in pixels. */
    aperture: number;
    /** How fast cards react. */
    speed: number;
    autopilot: boolean;
    /** Views with widgets: on the map as cards, otherwise as columns beside it. */
    widgetsIn: Layout[];
    pack: SoundPack;
    /** Volume in percent. */
    volume: number;
    /** Reverb in percent. */
    space: number;
    /** Bass in decibels. */
    bass: number;
    /** Buttons and windows can also be heard, not only the map. */
    hearsAll: boolean;
    /** The camera move when the app starts. */
    intro: boolean;
    /** Where the master opens, GitHub always opens opposite. */
    masterSide: Side;
    shapes: Shapes;
    /** Cards moved by hand, as a share of the area. */
    moved: Record<string, { x: number; y: number; isPlace?: boolean }>;
}

export const LAYOUTS: Layout[] = ['map', 'orbit', 'matrix', 'table'];
export const sorts = (): [SortKey, string][] => [
    ['recent', t.map.latest],
    ['state', t.map.status],
    ['tools', t.map.tools3],
    ['messages', t.map.messages2],
    ['duration', t.map.duration],
    ['name', t.map.name],
];

/** The same keys measure something different per kind, hence their own names; what is missing does not exist there. */
const NAMES: Record<TableKind, Partial<Record<SortKey, string>>> = {
    get session() { return Object.fromEntries(sorts()); },
    project: { get recent() { return t.map.latest; }, get state() { return t.map.openItems; }, get tools() { return t.map.tools3; }, get messages() { return t.map.sessions2; }, get duration() { return t.map.duration; }, get name() { return t.map.name; } },
    task: { get recent() { return t.map.latest; }, get state() { return t.map.status; }, get name() { return t.map.name; } },
    note: { get recent() { return t.map.links2; }, get tools() { return t.map.linksTo2; }, get messages() { return t.map.mentionedIn; }, get duration() { return t.map.length; }, get name() { return t.map.name; } },
};

export function sortsFor({ layout, table }: Pick<MapOptions, 'layout' | 'table'>): [SortKey, string][] {
    const names = NAMES[layout === 'table' ? table : 'session'];
    return sorts().flatMap(([key]): [SortKey, string][] => (names[key] ? [[key, names[key]]] : []));
}

const DEFAULTS: MapOptions = { layout: 'map', sort: 'recent', table: 'session', filter: '', tasks: true, taskOrder: 'important', taskFilter: 'all', showsUpdates: false, notes: false, ended: true, hub: '', lens: true, aperture: 170, speed: 14, autopilot: false, widgetsIn: ['map', 'table'], pack: 'flight', volume: 75, space: 48, bass: 1.5, hearsAll: true, intro: true, masterSide: 'left', shapes: 'folders', moved: {} };
const KEY = 'map-options';

function load(): MapOptions {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        if (typeof saved !== 'object' || saved === null) return DEFAULTS;
        const known = Object.fromEntries(Object.entries(saved).filter(([key, value]) => key in DEFAULTS && typeof value === typeof DEFAULTS[key as keyof MapOptions]));
        return { ...DEFAULTS, ...known, filter: '', autopilot: false };
    } catch {
        return DEFAULTS;
    }
}

let options = load();
const listeners = new Set<() => void>();

export const getOptions = () => options;

export function setOptions(patch: Partial<MapOptions>): void {
    options = { ...options, ...patch };
    localStorage.setItem(KEY, JSON.stringify(options));
    for (const listener of listeners) listener();
}

export function toggleWidgets(): void {
    const { layout, widgetsIn } = options;
    setOptions({ widgetsIn: widgetsIn.includes(layout) ? widgetsIn.filter((entry) => entry !== layout) : [...widgetsIn, layout] });
}

export function useOptions(): MapOptions {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }, getOptions);
}

export function cycle<T>(values: T[], current: T): T {
    return values[(values.indexOf(current) + 1) % values.length] ?? current;
}
