import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isTheme } from '../../shared/themes.ts';
import { APP_ICONS, isAppIcon } from '../../shared/app-icons.ts';
import { LANGUAGE_CHOICES } from '../../shared/speech.ts';
import type { DetachableKind, PromptTemplate, Settings, Station } from '../../shared/types.ts';
import type { PushRule } from '../../shared/push.ts';
import { WIDGET_KINDS, type WidgetEntry, type WidgetKind } from '../../shared/widgets.ts';
import type { SavedTerminal } from '../claude/terminals.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';
import { platform } from '../platform/index.ts';
import { PRODUCT } from '../../shared/product.ts';

export interface Rectangle {
    x: number;
    y: number;
    width: number;
    height: number;
}

export const HOME = homedir();
export const CLAUDE = join(HOME, '.claude');

function memoryFolders(): string[] {
    try {
        return readdirSync(join(CLAUDE, 'projects')).map((name) => join(CLAUDE, 'projects', name, 'memory')).filter(existsSync);
    } catch {
        return [];
    }
}

const FIRST_WIDGETS: WidgetKind[] = ['clock', 'builds', 'servers', 'docker', 'system', 'usage', 'music', 'today', 'prompts', 'health'];
const MOST_WIDGETS = 40;
const MOST_CONFIG = 20_000;

function readWidgets(value: unknown): WidgetEntry[] {
    if (!Array.isArray(value)) return FIRST_WIDGETS.map((kind) => ({ id: kind, kind, title: '', config: {} }));
    const seen = new Set<string>();
    return value.filter(isFields).flatMap((entry): WidgetEntry[] => {
        const { id, title, config } = entry;
        const kind = WIDGET_KINDS.find((known) => known === entry.kind);
        if (!kind || typeof id !== 'string' || !/^[\w-]{1,60}$/.test(id) || seen.has(id)) return [];
        seen.add(id);
        return [{ id, kind, title: typeof title === 'string' ? title.slice(0, 80) : '', config: isFields(config) && JSON.stringify(config).length <= MOST_CONFIG ? config : {} }];
    }).slice(0, MOST_WIDGETS);
}

/** Where people usually keep their projects. The first one that exists is suggested, the setup lets everyone change it. */
const PLACES = ['Developer', 'Projects', 'Code', 'dev', 'src', 'Documents/GitHub'];
const NOTES = ['wissen', 'knowledge', 'notes'];

const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();

/**
 * An existing folder, spelled as on the disk: macOS also finds `code` under `Code`, but Git and Claude Code then name
 * another path. Only `parent` is listed, for the content of `Documents` macOS would ask the person for permission.
 */
export function onDisk(parent: string, path: string): string | undefined {
    const [first = '', ...rest] = path.split('/');
    const names = existsSync(parent) ? readdirSync(parent) : [];
    const top = names.find((name) => name === first) ?? names.find((name) => isSame(name, first));
    if (!top) return undefined;
    const full = join(parent, top, ...rest);
    if (rest.length === 0 || !existsSync(full)) return rest.length === 0 ? full : undefined;
    const end = realpathSync.native(full).slice(-rest.join('/').length);
    return isSame(end, rest.join('/')) ? join(parent, top, end) : full;
}

const startFolders = (parent: string) => PLACES.flatMap((place) => onDisk(parent, place) ?? []);

export const startFolder = (home: string): string | undefined => startFolders(home)[0];

/** Folders with a usual name directly on other drives, only to suggest them. */
export function foldersOn(roots: string[]): string[] {
    return roots.flatMap((root) => {
        try {
            return startFolders(root);
        } catch {
            // A drive that is locked or not ready.
            return [];
        }
    });
}

function defaults(): Settings {
    const workspace = startFolder(HOME);
    return {
        theme: 'oblivion',
        sound: true,
        workspace: workspace ?? HOME,
        projectRoots: workspace ? [workspace] : [],
        knowledgeRoots: [...(workspace ? NOTES.flatMap((name) => onDisk(workspace, name) ?? []) : []), ...memoryFolders()],
        hiddenFolders: ['private'],
        claudeArgs: [],
        ownStatusLine: false,
        showShots: true,
        issueAlerts: true,
        updateCheck: true,
        trustedRepos: [],
        closesIssues: [],
        keepIssuesOpen: [],
        dayFolder: join(HOME, 'Desktop'),
        dayReviewAt: '',
        relayText: '',
        relayAuto: false,
        awayMinutes: 20,
        pushRules: {},
        projectColors: {},
        templates: [],
        stations: [],
        widgets: readWidgets(undefined),
        masterRemote: true,
        isSetUp: true,
        ownerName: '',
        editor: '',
        mailCommand: '',
        fewColors: false,
        appIcon: APP_ICONS[0],
        masterTitle: `${PRODUCT} Master`,
        masterAutostart: true,
        staysInProject: true,
        separateLogins: true,
        bars: 'auto',
        textScale: 1,
        terminalSize: 13,
        panels: { steps: true, diff: true, preview: true },
        detached: [],
        language: 'auto',
    };
}

/** `owner/repo` */
const REPO = /^[\w.-]+\/[\w.-]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const strings = (value: unknown, fallback: string[]) => (Array.isArray(value) && value.every((entry) => typeof entry === 'string') ? value : fallback);

const folders = (value: unknown, fallback: string[]) => [...new Set(strings(value, fallback).map(platform.files.native))];

const TEXT_SCALE = [0.8, 2] as const;
const AWAY_MINUTES = [5, 240] as const;
const TERMINAL_SIZE = [9, 28] as const;
export const DETACHABLE: DetachableKind[] = ['diff', 'preview'];
const within = (value: unknown, [low, high]: readonly [number, number], fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback);
const isOn = (panels: unknown, kind: string) => !isFields(panels) || panels[kind] !== false;

const texts = (value: unknown): Record<string, string> => (isFields(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string')) : {});
const isTemplate = (value: unknown): value is PromptTemplate => isFields(value) && [value.id, value.title, value.text].every((entry) => typeof entry === 'string');

const isStation = (value: unknown): value is Station => isFields(value) && typeof value.name === 'string' && typeof value.url === 'string' && /^https:\/\/\S+$/.test(value.url);

const isRule = (value: unknown): value is PushRule => value === 'live' || value === 'safe' || value === 'never';
const readRules = (value: unknown): Settings['pushRules'] => (isFields(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, PushRule] => /^[\w.-]+\/[\w.-]+(:\S+)?$/.test(entry[0]) && isRule(entry[1]))) : {});

export function readSettings(value: unknown): Settings {
    const base = defaults();
    if (!isFields(value)) return base;
    return {
        theme: isTheme(value.theme) ? value.theme : base.theme,
        fewColors: value.fewColors === true,
        appIcon: isAppIcon(value.appIcon) ? value.appIcon : base.appIcon,
        sound: typeof value.sound === 'boolean' ? value.sound : base.sound,
        workspace: typeof value.workspace === 'string' && existsSync(value.workspace) ? platform.files.native(value.workspace) : base.workspace,
        projectRoots: folders(value.projectRoots, base.projectRoots),
        knowledgeRoots: folders(value.knowledgeRoots, base.knowledgeRoots),
        hiddenFolders: strings(value.hiddenFolders, base.hiddenFolders),
        claudeArgs: strings(value.claudeArgs, base.claudeArgs),
        ownStatusLine: typeof value.ownStatusLine === 'boolean' ? value.ownStatusLine : base.ownStatusLine,
        showShots: typeof value.showShots === 'boolean' ? value.showShots : base.showShots,
        trustedRepos: strings(value.trustedRepos, base.trustedRepos),
        updateCheck: value.updateCheck !== false,
        issueAlerts: typeof value.issueAlerts === 'boolean' ? value.issueAlerts : base.issueAlerts,
        closesIssues: strings(value.closesIssues, base.closesIssues).filter((repo) => REPO.test(repo)),
        keepIssuesOpen: strings(value.keepIssuesOpen, base.keepIssuesOpen).filter((repo) => REPO.test(repo)),
        dayFolder: typeof value.dayFolder === 'string' ? value.dayFolder.trim().slice(0, 1000) : base.dayFolder,
        dayReviewAt: typeof value.dayReviewAt === 'string' && TIME.test(value.dayReviewAt) ? value.dayReviewAt : base.dayReviewAt,
        relayText: typeof value.relayText === 'string' ? value.relayText.trim().slice(0, 8000) : base.relayText,
        relayAuto: typeof value.relayAuto === 'boolean' ? value.relayAuto : base.relayAuto,
        awayMinutes: value.awayMinutes === 0 ? 0 : within(value.awayMinutes, AWAY_MINUTES, base.awayMinutes),
        pushRules: readRules(value.pushRules),
        projectColors: texts(value.projectColors),
        templates: Array.isArray(value.templates) ? value.templates.filter(isTemplate) : base.templates,
        stations: Array.isArray(value.stations) ? value.stations.filter(isStation) : base.stations,
        widgets: readWidgets(value.widgets),
        isSetUp: value.isSetUp !== false,
        ownerName: typeof value.ownerName === 'string' ? value.ownerName.trim().slice(0, 40) : base.ownerName,
        editor: typeof value.editor === 'string' ? value.editor : base.editor,
        mailCommand: typeof value.mailCommand === 'string' ? value.mailCommand.trim().slice(0, 1000) : base.mailCommand,
        masterRemote: typeof value.masterRemote === 'boolean' ? value.masterRemote : base.masterRemote,
        masterTitle: typeof value.masterTitle === 'string' && value.masterTitle.trim() ? value.masterTitle.trim().slice(0, 60) : base.masterTitle,
        masterAutostart: typeof value.masterAutostart === 'boolean' ? value.masterAutostart : base.masterAutostart,
        separateLogins: typeof value.separateLogins === 'boolean' ? value.separateLogins : base.separateLogins,
        staysInProject: typeof value.staysInProject === 'boolean' ? value.staysInProject : base.staysInProject,
        bars: value.bars === 'compact' || value.bars === 'tall' ? value.bars : base.bars,
        textScale: within(value.textScale, TEXT_SCALE, base.textScale),
        terminalSize: within(value.terminalSize, TERMINAL_SIZE, base.terminalSize),
        panels: { steps: isOn(value.panels, 'steps'), diff: isOn(value.panels, 'diff'), preview: isOn(value.panels, 'preview') },
        detached: DETACHABLE.filter((kind) => Array.isArray(value.detached) && value.detached.includes(kind)),
        language: LANGUAGE_CHOICES.find((choice) => choice === value.language) ?? base.language,
    };
}

function readTerminals(value: unknown): SavedTerminal[] {
    if (!Array.isArray(value)) return [];
    const claude = new Set(value.filter(isFields).filter((entry) => entry.kind === 'claude').map((entry) => entry.id));
    return value.filter(isFields).flatMap((entry) => {
        if (typeof entry.id !== 'string' || typeof entry.cwd !== 'string' || (entry.kind !== 'claude' && entry.kind !== 'shell')) return [];
        return [{ id: entry.id, kind: entry.kind, cwd: platform.files.native(entry.cwd), title: String(entry.title ?? ''), running: false, ...(typeof entry.project === 'string' ? { project: platform.files.native(entry.project) } : {}), ...(typeof entry.belongsTo === 'string' && entry.kind === 'shell' && claude.has(entry.belongsTo) ? { belongsTo: entry.belongsTo } : {}), ...(entry.role === 'master' ? { role: 'master' as const } : {}), ...(typeof entry.sessionId === 'string' ? { sessionId: entry.sessionId } : {}), ...(typeof entry.draft === 'string' && entry.kind === 'claude' ? { draft: entry.draft } : {}) }];
    });
}

/** Settings and open windows that survive a restart. */
export class Store {
    settings: Settings;
    readonly terminals: SavedTerminal[];
    private readonly folder: string;

    constructor(folder: string) {
        this.folder = folder;
        const saved = readJson(join(folder, 'settings.json'));
        this.settings = saved === undefined ? { ...readSettings({}), isSetUp: false, masterRemote: false, dayFolder: '' } : readSettings(saved);
        this.terminals = readTerminals(readJson(join(folder, 'terminals.json')));
    }

    saveSettings(patch: Partial<Settings>): Settings {
        this.settings = readSettings({ ...this.settings, ...patch });
        writeJson(join(this.folder, 'settings.json'), this.settings);
        return this.settings;
    }

    /** Position and size of a window the last time. */
    bounds(name: string): Rectangle | undefined {
        const saved = readJson(join(this.folder, 'windows.json'));
        const value = isFields(saved) ? saved[name] : undefined;
        if (!isFields(value)) return undefined;
        const { x, y, width, height } = value;
        return [x, y, width, height].every((entry) => typeof entry === 'number') ? ({ x, y, width, height } as Rectangle) : undefined;
    }

    saveBounds(name: string, bounds: Rectangle): void {
        const path = join(this.folder, 'windows.json');
        const saved = readJson(path);
        writeJson(path, { ...(isFields(saved) ? saved : {}), [name]: bounds });
    }

    saveTerminals(terminals: SavedTerminal[]): void {
        writeJson(join(this.folder, 'terminals.json'), terminals);
    }
}
