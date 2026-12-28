import { release } from 'node:os';
import type { Operator, WindowPart } from '../../shared/devices.ts';
import { system } from '../../shared/platform.ts';
import type { TerminalSize } from '../../shared/terminal.ts';
import type { OpenTerminal, Project, SessionSummary } from '../../shared/types.ts';
import type { Terminals } from '../claude/terminals.ts';
import { textOf, type Fields } from '../lib/fields.ts';
import type { Devices } from './Devices.ts';
import type { Inbox } from './Inbox.ts';
import type { Link } from './Link.ts';

/** Collects what comes in quick succession, too short to be noticed while typing. */
const COLLECTED = 8;
const LONGEST_OUTPUT = 64_000;
/** So much may be on its way without the other device having confirmed it. */
const MOST_UNSEEN = 256_000;
/** Whoever cannot keep up gets the end again instead of everything in between. */
const SKIPPED_TO = 100_000;
const LONGEST_INPUT = 64_000;
const MOST_WINDOWS = 4;
const LARGEST = 1000;
/** Switching between two windows is not a new visit. */
const SAME_VISIT = 600_000;

interface Viewer {
    link: Link;
    view: string;
    terminalId: string;
    /** Position in the output up to where it was sent, and up to where it has arrived. */
    sent: number;
    seen: number;
    /** Its screen is empty or no longer right. */
    isFresh: boolean;
    /** Everything before this was there already when the screen was drawn. */
    replayedTo: number;
}

export interface OperatorAccess {
    sessions: () => SessionSummary[];
    projects: () => Project[];
    terminals: Pick<Terminals, 'list' | 'own' | 'outputOf' | 'start' | 'write' | 'resize' | 'leave' | 'sizeOf' | 'owns'>;
    /** Starts Claude in this project, with an empty input. */
    startIn: (project: string) => OpenTerminal;
    inbox: Inbox;
    onChange: (operators: Operator[]) => void;
    onVisit: (deviceName: string, title: string) => void;
}

export const windowsBuild = () => (system() === 'windows' ? Number(release().split('.')[2]) || 0 : 0);

function readSize({ cols, rows }: Fields): TerminalSize | undefined {
    const isFine = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= LARGEST;
    return isFine(cols) && isFine(rows) ? { cols, rows } : undefined;
}

function readView(value: unknown): { window: string; part: WindowPart } | undefined {
    const [window = '', part, more] = textOf(value).split('/');
    return (part === 'claude' || part === 'shell') && more === undefined ? { window, part } : undefined;
}

/**
 * Lets another device use the windows of this computer. That is full control, so the permission and the window
 * are looked up again for every single message, whatever was true when the window was opened.
 */
export class Operators {
    private readonly devices: Devices;
    private readonly access: OperatorAccess;
    private readonly viewers = new Map<string, Viewer>();
    private readonly visits = new Map<string, number>();
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(devices: Devices, access: OperatorAccess) {
        this.devices = devices;
        this.access = access;
        const allowed = <T>(work: (link: Link, body: Fields) => T) => (link: Link, body: Fields): T => {
            if (!this.devices.mayOperate(link.id)) throw new Error('forbidden');
            return work(link, body);
        };
        devices.add({
            actions: {
                'terminal-watch': (link, body) => this.watch(link, body),
                'window-open': allowed((_link, body) => this.open(textOf(body.project))),
                'file-begin': allowed((link, body) => ({ file: access.inbox.begin(link.id, textOf(body.name), Number(body.size)) })),
                'file-part': allowed((link, body) => {
                    const path = access.inbox.add(link.id, textOf(body.file), Buffer.from(textOf(body.data), 'base64'));
                    return path === undefined ? {} : { path };
                }),
            },
            events: {
                'terminal-type': (link, body) => this.type(link, body),
                'terminal-fit': (link, body) => this.fit(link, body),
                'terminal-seen': (link, body) => this.confirm(link, body),
                'terminal-leave': (link, body) => this.remove((viewer) => viewer.link === link && viewer.view === body.view),
            },
            // A new connection can replace the old one without that one being reported as gone.
            onUp: (link) => {
                access.inbox.drop(link.id);
                this.remove((viewer) => viewer.link.id === link.id && viewer.link !== link);
            },
            onDown: (link) => {
                access.inbox.drop(link.id);
                this.remove((viewer) => viewer.link === link);
            },
            onForget: (id) => {
                access.inbox.drop(id);
                this.forgetVisits(id);
                this.remove((viewer) => viewer.link.id === id);
            },
        });
    }

    /** A permission may have been taken away. */
    changed(): void {
        for (const { id, mayOperate } of this.devices.state().devices) {
            if (mayOperate) continue;
            this.access.inbox.drop(id);
            this.forgetVisits(id);
        }
        for (const { link, view } of this.viewers.values()) if (!this.devices.mayOperate(link.id)) link.tell('terminal-gone', { view });
        this.remove((viewer) => !this.devices.mayOperate(viewer.link.id));
    }

    list(): Operator[] {
        const found = [...this.viewers.values()].map(({ terminalId, link }): Operator => ({ terminalId, deviceId: link.id, deviceName: this.devices.nameOf(link.id) }));
        return found.sort((a, b) => a.terminalId.localeCompare(b.terminalId));
    }

    /** The window, if this device may use it right now. */
    windowFor(link: Link, window: string): OpenTerminal | undefined {
        return this.devices.mayOperate(link.id) ? this.windowOf(window) : undefined;
    }

    private readonly key = (link: Link, view: string) => `${link.id} ${view}`;

    /** Only Claude windows with a session the other device sees anyway: not the master and no worker. */
    private windowOf(id: string): OpenTerminal | undefined {
        const terminal = this.access.terminals.list().find((entry) => entry.id === id && entry.kind === 'claude' && entry.role !== 'master');
        const isWorker = terminal !== undefined && this.access.sessions().some((session) => session.id === terminal.sessionId && session.lead);
        return isWorker ? undefined : terminal;
    }

    private isOpenTo({ link, terminalId, view }: Viewer): boolean {
        const place = readView(view);
        const window = place && this.windowOf(place.window);
        if (!window || !this.devices.mayOperate(link.id)) return false;
        return place.part === 'claude' ? window.id === terminalId : this.access.terminals.list().some((entry) => entry.id === terminalId && entry.belongsTo === window.id);
    }

    private viewerOf(link: Link, body: Fields): Viewer | undefined {
        const viewer = this.viewers.get(this.key(link, textOf(body.view)));
        return viewer?.link === link && this.isOpenTo(viewer) ? viewer : undefined;
    }

    private watch(link: Link, body: Fields): Fields {
        const { terminals } = this.access;
        const [view, size, place] = [textOf(body.view), readSize(body), readView(body.view)];
        if (!this.devices.mayOperate(link.id)) return { refusal: 'forbidden' };
        const window = place && this.windowOf(place.window);
        if (!window || !size) return { refusal: 'gone' };
        const key = this.key(link, view);
        if (!this.viewers.has(key) && [...this.viewers.values()].filter((viewer) => viewer.link === link).length >= MOST_WINDOWS) return { refusal: 'many' };
        const terminal = place.part === 'claude' ? window : terminals.own(window.id, false);
        // Also without a running program, so that this device can own the size once it runs.
        terminals.resize(terminal.id, size.cols, size.rows, link.id);
        // After a broken connection only what is still running is shown again.
        if (terminal.running || body.isStart === true) terminals.start(terminal.id, size.cols, size.rows, link.id);
        this.viewers.set(key, { link, view, terminalId: terminal.id, sent: 0, seen: 0, isFresh: true, replayedTo: 0 });
        this.noteVisit(link.id, window);
        this.publish();
        this.plan();
        return { isRunning: terminals.list().some((entry) => entry.id === terminal.id && entry.running) };
    }

    /** Allowed again, it is a new visit and is announced as one. */
    private forgetVisits(deviceId: string): void {
        for (const key of [...this.visits.keys()]) if (key.startsWith(`${deviceId} `)) this.visits.delete(key);
    }

    private noteVisit(deviceId: string, window: OpenTerminal): void {
        const key = `${deviceId} ${window.id}`;
        const isNew = Date.now() - (this.visits.get(key) ?? 0) > SAME_VISIT;
        this.visits.set(key, Date.now());
        if (isNew) this.access.onVisit(this.devices.nameOf(deviceId), this.access.sessions().find((session) => session.id === window.sessionId)?.title ?? window.title);
    }

    private open(target: string): Fields {
        const project = this.access.projects().find((entry) => entry.path === target);
        if (!project) return { refusal: 'project' };
        return { session: this.access.startIn(project.path).sessionId };
    }

    private type(link: Link, body: Fields): void {
        const viewer = this.viewerOf(link, body);
        const data = textOf(body.data);
        if (viewer && data.length <= LONGEST_INPUT) this.access.terminals.write(viewer.terminalId, data, link.id);
    }

    private fit(link: Link, body: Fields): void {
        const [viewer, size] = [this.viewerOf(link, body), readSize(body)];
        if (viewer && size) this.access.terminals.resize(viewer.terminalId, size.cols, size.rows, link.id);
    }

    private confirm(link: Link, body: Fields): void {
        const viewer = this.viewers.get(this.key(link, textOf(body.view)));
        if (viewer?.link !== link || typeof body.upTo !== 'number') return;
        viewer.seen = Math.min(viewer.sent, Math.max(viewer.seen, body.upTo));
        this.plan();
    }

    private remove(isGone: (viewer: Viewer) => boolean): void {
        const gone = [...this.viewers].filter(([, viewer]) => isGone(viewer));
        if (gone.length === 0) return;
        for (const [key] of gone) this.viewers.delete(key);
        for (const [, { terminalId, link }] of gone) this.access.terminals.leave(terminalId, link.id);
        this.publish();
    }

    private publish(): void {
        this.access.onChange(this.list());
    }

    /* From the terminals of this computer */

    output(terminalId: string): void {
        if (this.viewers.size > 0 && this.watching(terminalId).length > 0) this.plan();
    }

    /** Begun again, so every screen starts empty as well. */
    started(terminalId: string): void {
        for (const viewer of this.watching(terminalId)) viewer.isFresh = true;
        this.output(terminalId);
    }

    ended(terminalId: string): void {
        this.flush();
        for (const { link, view } of this.watching(terminalId)) link.tell('terminal-exit', { view });
    }

    sized(terminalId: string, size: TerminalSize): void {
        for (const viewer of this.watching(terminalId)) if (!viewer.isFresh) this.tellSize(viewer, size);
    }

    private watching(terminalId: string): Viewer[] {
        return [...this.viewers.values()].filter((viewer) => viewer.terminalId === terminalId);
    }

    private tellSize({ link, view, terminalId }: Viewer, { cols, rows }: TerminalSize): void {
        link.tell('terminal-size', { view, cols, rows, isForeign: !this.access.terminals.owns(terminalId, link.id) });
    }

    private plan(): void {
        this.timer ??= setTimeout(() => this.flush(), COLLECTED);
    }

    private flush(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        for (const viewer of [...this.viewers.values()]) {
            if (this.isOpenTo(viewer)) this.pump(viewer);
            else {
                viewer.link.tell('terminal-gone', { view: viewer.view });
                this.remove((entry) => entry === viewer);
            }
        }
    }

    private pump(viewer: Viewer): void {
        const { link, view, terminalId } = viewer;
        const log = this.access.terminals.outputOf(terminalId);
        if (!log) return;
        if (viewer.isFresh || viewer.sent < log.start) {
            const { modes, from } = log.replay(viewer.isFresh ? undefined : SKIPPED_TO);
            [viewer.isFresh, viewer.sent, viewer.seen, viewer.replayedTo] = [false, from, from, log.end];
            link.tell('terminal-reset', { view, windowsBuild: windowsBuild(), modes });
            const size = this.access.terminals.sizeOf(terminalId);
            if (size) this.tellSize(viewer, size);
        }
        while (viewer.sent < log.end && viewer.sent - viewer.seen < MOST_UNSEEN) {
            const isReplay = viewer.sent < viewer.replayedTo;
            const data = log.slice(viewer.sent, Math.min(LONGEST_OUTPUT, isReplay ? viewer.replayedTo - viewer.sent : LONGEST_OUTPUT));
            viewer.sent += data.length;
            link.tell('terminal-output', { view, data, end: viewer.sent, ...(isReplay ? { isReplay } : {}) });
        }
    }
}
