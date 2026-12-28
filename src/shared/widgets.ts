export const WIDGET_KINDS = ['servers', 'prompts', 'music', 'usage', 'system', 'today', 'clock', 'builds', 'docker', 'unsaved', 'timer', 'countdown', 'pictures', 'weather', 'status', 'evdina', 'health', 'custom'] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

/** A widget on the map. Of some kinds there are several, each with its own details. */
export interface WidgetEntry {
    id: string;
    kind: WidgetKind;
    /** Its own name, empty means like the kind. */
    title: string;
    config: Record<string, unknown>;
}

/** Characters in the details of a widget. More is not kept, so the form does not save it in the first place. */
export const MOST_CONFIG = 200_000;
export const MOST_TEXT = 20_000;

/** Blocks of a custom widget. */
export type Block = { id: string; label: string } & (
    /** Older texts are not marked and stay exactly as they were written, until someone edits them. */
    | { type: 'text'; isMarkdown?: true }
    | { type: 'value'; url: string; path: string; unit: string }
    | { type: 'bar'; url: string; path: string; most: number }
    | { type: 'list'; url: string; path: string; field: string }
    | { type: 'link'; url: string }
    | { type: 'command'; command: string; project: string }
);
export type BlockType = Block['type'];

const words = (value: unknown) => (typeof value === 'string' ? value : '');

/** Reads blocks from saved details; unknown ones are dropped. */
export function readBlocks(value: unknown): Block[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry: unknown): Block[] => {
        if (typeof entry !== 'object' || entry === null) return [];
        const raw = entry as Record<string, unknown>;
        const base = { id: words(raw.id), label: words(raw.label) };
        const source = { url: words(raw.url), path: words(raw.path) };
        if (!base.id) return [];
        if (raw.type === 'text') return [{ ...base, type: 'text', ...(raw.isMarkdown === true ? { isMarkdown: true as const } : {}) }];
        if (raw.type === 'value') return [{ ...base, ...source, type: 'value', unit: words(raw.unit) }];
        if (raw.type === 'bar') return [{ ...base, ...source, type: 'bar', most: Number(raw.most) || 100 }];
        if (raw.type === 'list') return [{ ...base, ...source, type: 'list', field: words(raw.field) }];
        if (raw.type === 'link') return [{ ...base, type: 'link', url: source.url }];
        if (raw.type === 'command') return [{ ...base, type: 'command', command: words(raw.command), project: words(raw.project) }];
        return [];
    });
}

export type Health = 'up' | 'down' | 'pending' | 'maintenance';

export interface Monitor {
    name: string;
    health: Health;
    /** Response time in milliseconds, if measured. */
    ping?: number;
    /** 0 to 1 over the last 24 hours. */
    uptime?: number;
    /** The last checks, the newest at the end. */
    beats: { health: Health; ping?: number; at: string }[];
}

export interface StatusPage {
    title: string;
    incident: string;
    monitors: Monitor[];
}

export interface Weather {
    place: string;
    temperature: number;
    feels: number;
    wind: number;
    code: number;
    isDay: boolean;
    days: { date: string; code: number; low: number; high: number; rain: number }[];
}

export interface BlockResult {
    id: string;
    /** Value for number and bar, rows for a list. */
    value?: string | number;
    rows?: string[];
    error?: string;
}

export interface Container {
    id: string;
    name: string;
    image: string;
    /** Compose project, otherwise empty. */
    group: string;
    /** Folder Compose was started from. */
    folder: string;
    isRunning: boolean;
    health: 'healthy' | 'unhealthy' | 'starting' | 'none';
    status: string;
    ports: string;
    cpu: number;
    memory: number;
}

export interface DockerState {
    state: 'on' | 'off' | 'missing';
    containers: Container[];
}

export interface EvdinaProduct {
    name: string;
    errors: { title: string; count: number; at: string }[];
    tickets: { title: string; at: string }[];
    feedback: { title: string; at: string }[];
}

export interface EvdinaData {
    state: 'on' | 'login';
    products: EvdinaProduct[];
}

/** A command from a custom widget. */
export interface CommandRun {
    /** Widget and block, `widget/block`. */
    key: string;
    state: 'running' | 'ok' | 'failed' | 'stopped';
    startedAt: number;
    endedAt: number;
    output: string;
}
