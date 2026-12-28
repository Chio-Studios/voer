import { remoteKey, type RemoteSession, type SharedSession } from '../../shared/devices.ts';
import type { ChatMessage, SessionDetail, SessionState, SessionSummary, Snapshot, Step, ToolMix } from '../../shared/types.ts';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import { projectName } from '../projects/git.ts';
import type { Devices, DeviceTopic } from './Devices.ts';
import type { Link } from './Link.ts';

const MOST_SESSIONS = 60;
/** Of the ended ones only the latest, for looking something up. */
const MOST_ENDED = 10;
/** Two are visible at the same time, one more while switching. */
const MOST_WATCHED = 3;
const MOST_STEPS = 300;
const MOST_MESSAGES = 400;
const LONGEST_MESSAGE = 40_000;
/** Well below what a connection accepts in one message. */
const MOST_DETAIL = 600_000;
const EVERY = 800;
const KEPT_DETAILS = 6;
const ENDED_TAKES = 3000;

const STATES: SessionState[] = ['busy', 'asks', 'done', 'ready', 'paused', 'ended'];
const LATEST = 8.64e15;
/** What a date can hold, everything above breaks when it is written out. */
export const moment = (value: unknown) => Math.min(LATEST, amount(value));
export const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
/** Line breaks in a title would let it look like something of its own, for a person as well as for Claude. */
export const line = (value: unknown, most: number) => textOf(value).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').slice(0, most);
const short = (value: unknown, most: number) => textOf(value).slice(0, most);

/** What the master said before `/clear` is a session of its own, but still the master. */
function formerOf(sessions: SessionSummary[], master: string | undefined): Set<string> {
    const former = new Set<string>();
    for (let id = master; id !== undefined && !former.has(id); id = sessions.find((session) => session.id === id)?.previous) former.add(id);
    return former;
}

type Shared = Pick<Snapshot, 'sessions' | 'terminals' | 'projects' | 'statuses' | 'settings'>;

/** The open sessions as the other devices get to see them. The master and workers stay out, like on the own map. */
export function sessionsToShare({ sessions, terminals, projects, statuses, settings }: Shared, isEnded = false): SharedSession[] {
    const master = terminals.find((terminal) => terminal.role === 'master')?.sessionId;
    const former = formerOf(sessions, master);
    return sessions
        // An ended one from the start folder may be an old conversation of the master, nothing tells them apart.
        .filter((session) => !former.has(session.id) && !(isEnded && session.cwd === settings.workspace))
        .filter((session) => (session.state === 'ended') === isEnded && !session.lead && session.id !== master)
        .slice(0, isEnded ? MOST_ENDED : MOST_SESSIONS)
        .map((session) => {
            const terminal = terminals.find((entry) => entry.id === session.terminalId);
            const folder = terminal?.project ?? session.repos.find((repo) => repo !== settings.workspace) ?? session.cwd;
            const project = projects.find((entry) => entry.path === folder);
            const context = statuses.find((status) => status.sessionId === session.id)?.contextUsed;
            const { id, title, state, startedAt, updatedAt, toolCount, messageCount, mix, topTools } = session;
            return {
                id,
                title: title.slice(0, 200),
                state,
                startedAt,
                updatedAt,
                toolCount,
                messageCount,
                mix,
                topTools: topTools.slice(0, 3),
                lastText: session.lastText.slice(0, 400),
                lastStep: session.lastStep.slice(0, 200),
                project: project?.name ?? projectName(folder).name,
                folder,
                github: project?.github ?? '',
                workers: sessions.filter((entry) => entry.lead === id && entry.state === 'busy').length,
                ...(context === undefined ? {} : { context }),
                ...(terminal ? { window: { id: terminal.id, isRunning: terminal.running, isShellRunning: terminals.some((entry) => entry.belongsTo === terminal.id && entry.running) } } : {}),
            };
        });
}

const ID = /^[\w-]{1,80}$/;

function readWindow(value: unknown): Pick<SharedSession, 'window'> {
    if (!isFields(value) || !ID.test(textOf(value.id))) return {};
    return { window: { id: textOf(value.id), isRunning: value.isRunning === true, isShellRunning: value.isShellRunning === true } };
}

function readMix(value: unknown): ToolMix {
    const [read, edit, terminal, browser, team] = Array.isArray(value) ? value.map(amount) : [];
    return [read ?? 0, edit ?? 0, terminal ?? 0, browser ?? 0, team ?? 0];
}

/** From another device, so nothing about its shape is certain. */
export function readShared(value: unknown): SharedSession[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value.slice(0, MOST_SESSIONS).filter(isFields).flatMap((entry): SharedSession[] => {
        const id = textOf(entry.id);
        const state = STATES.find((known) => known === entry.state);
        if (!ID.test(id) || !state || seen.has(id)) return [];
        seen.add(id);
        const topTools = Array.isArray(entry.topTools) ? entry.topTools.slice(0, 3).flatMap((tool): [string, number][] => (Array.isArray(tool) ? [[line(tool[0], 60), amount(tool[1])]] : [])) : [];
        return [{ id, state, title: line(entry.title, 200), startedAt: moment(entry.startedAt), updatedAt: moment(entry.updatedAt), toolCount: amount(entry.toolCount), messageCount: amount(entry.messageCount), mix: readMix(entry.mix), topTools, lastText: short(entry.lastText, 400), lastStep: line(entry.lastStep, 200), project: line(entry.project, 200), folder: line(entry.folder, 1000), github: /^[\w.-]+\/[\w.-]+$/.test(textOf(entry.github)) ? textOf(entry.github) : '', workers: amount(entry.workers), ...(entry.context === undefined ? {} : { context: Math.min(100, amount(entry.context)) }), ...readWindow(entry.window) }];
    });
}

/** Conversation and steps, from the end as much as fits. Pictures and what tools have read stay on the device. */
export function detailToShare({ messages, steps }: SessionDetail): Fields {
    const shown = messages.slice(-MOST_MESSAGES).map(({ at, from, text }) => ({ at, from, text: text.slice(0, LONGEST_MESSAGE) }));
    let size = 0;
    const first = shown.findLastIndex((message) => (size += Buffer.byteLength(JSON.stringify(message))) > MOST_DETAIL);
    return { messages: shown.slice(first + 1), steps: steps.slice(-MOST_STEPS).map(({ id, at, tool, label, state, durationMs }) => ({ id, at, tool: tool.slice(0, 60), label: label.slice(0, 200), state, ...(durationMs === undefined ? {} : { durationMs }) })) };
}

export function readDetail(key: string, { messages, steps }: Fields): SessionDetail {
    const list = (value: unknown, most: number) => (Array.isArray(value) ? value.slice(-most).filter(isFields) : []);
    return {
        id: key,
        messages: list(messages, MOST_MESSAGES).map((entry): ChatMessage => ({ at: moment(entry.at), from: entry.from === 'user' ? 'user' : 'claude', text: short(entry.text, LONGEST_MESSAGE) })),
        steps: list(steps, MOST_STEPS).map((entry, index): Step => ({ id: short(entry.id, 100) || String(index), at: moment(entry.at), tool: short(entry.tool, 60), label: short(entry.label, 200), state: entry.state === 'running' || entry.state === 'error' ? entry.state : 'ok', images: 0, ...(entry.durationMs === undefined ? {} : { durationMs: amount(entry.durationMs) }) })),
        shots: [],
        ports: [],
    };
}

interface SessionAccess {
    state: () => Shared;
    detail: (sessionId: string) => Promise<SessionDetail | null>;
    onRemotes: (remotes: RemoteSession[]) => void;
    onDetail: (detail: SessionDetail) => void;
    isFocused: () => boolean;
}

/** Shows the own open sessions to the paired devices, and theirs here. */
export class SharedSessions {
    private readonly devices: Devices;
    private readonly access: SessionAccess;
    /** What the others follow here, and up to where they have it. */
    private readonly followed = new WeakMap<Link, Map<string, string>>();
    private readonly sent = new WeakMap<Link, string>();
    private readonly remotes = new Map<string, { sessions: SharedSession[]; isAway: boolean }>();
    private readonly details = new Map<string, SessionDetail>();
    /** Finished over there and looked at here, with the time of its last line. */
    private readonly seen = new Map<string, number>();
    private watching: string[] = [];
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(devices: Devices, access: SessionAccess) {
        this.devices = devices;
        this.access = access;
        const topic: DeviceTopic = {
            actions: {
                ended: () => ({ list: sessionsToShare(this.access.state(), true) }),
                // The latest state once, for the master of the other device.
                read: async (_link, body) => {
                    const id = textOf(body.session);
                    const state = this.access.state();
                    const detail = [...sessionsToShare(state), ...sessionsToShare(state, true)].some((session) => session.id === id) ? await this.access.detail(id) : null;
                    return detail ? detailToShare({ ...detail, messages: detail.messages.slice(-12), steps: [] }) : {};
                },
            },
            events: {
                sessions: (link, body) => this.take(link, body.list),
                follow: (link, body) => this.follow(link, body.sessions),
                detail: (link, body) => this.takeDetail(link, body),
            },
            onUp: (link) => {
                this.share(link);
                this.tellWatching(link);
            },
            onDown: (link) => {
                const known = this.remotes.get(link.id);
                if (known) this.remotes.set(link.id, { ...known, isAway: true });
                this.publish();
            },
            onForget: (id) => this.forget(id),
            onOff: () => {
                for (const id of [...this.remotes.keys()]) this.forget(id);
            },
        };
        devices.add(topic);
    }

    /** Something has changed here. Collected, because a working session writes all the time. */
    changed(): void {
        if (this.timer || this.devices.connected().length === 0) return;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            for (const link of this.devices.connected()) this.share(link);
        }, EVERY);
    }

    /** Also after renaming, the name on the cards comes from the pairing. */
    publish(): void {
        this.access.onRemotes(this.list());
    }

    list(): RemoteSession[] {
        return [...this.remotes].flatMap(([deviceId, { sessions, isAway }]) => sessions.map((session) => this.remote(deviceId, session, isAway)));
    }

    /** The latest ended sessions of a device, asked for when needed. Empty if it does not answer. */
    async endedOn(deviceId: string): Promise<RemoteSession[]> {
        const answer = await this.devices.link(deviceId)?.ask('ended', {}, ENDED_TAKES).catch(() => undefined);
        return readShared(answer?.list).filter(({ state }) => state === 'ended').map((session) => this.remote(deviceId, session, false));
    }

    private remote(deviceId: string, session: SharedSession, isAway: boolean): RemoteSession {
        const key = remoteKey(deviceId, session.id);
        return { ...session, state: session.state === 'done' && this.seen.has(key) ? 'ready' : session.state, key, deviceId, deviceName: this.devices.nameOf(deviceId), isAway };
    }

    /** Like an own session, a finished one is only waiting until someone has looked at it. The other device does not hear of it. */
    seeWatched(): void {
        const finished = this.list().filter(({ key, state }) => state === 'done' && this.watching.includes(key));
        for (const { key, updatedAt } of finished) this.seen.set(key, updatedAt);
        if (finished.length > 0) this.publish();
    }

    /** It has worked again since, perhaps while there was no connection. */
    private forgetSeen(deviceId: string, sessions: SharedSession[]): void {
        const wasAway = this.remotes.get(deviceId)?.isAway === true;
        const known = new Map(sessions.map((session) => [remoteKey(deviceId, session.id), session]));
        for (const [key, at] of this.seen) {
            const session = known.get(key);
            if (key.startsWith(`${deviceId}/`) && (session?.state !== 'done' || (wasAway && session.updatedAt !== at))) this.seen.delete(key);
        }
    }

    /** Which sessions of others someone is looking at here. What is known of them is shown at once. */
    watch(keys: string[]): void {
        this.watching = keys.slice(0, MOST_WATCHED);
        this.seeWatched();
        for (const key of this.watching) {
            const known = this.details.get(key);
            if (known) this.access.onDetail(known);
        }
        for (const link of this.devices.connected()) this.tellWatching(link);
    }

    private tellWatching(link: Link): void {
        link.tell('follow', { sessions: this.watching.filter((key) => key.startsWith(`${link.id}/`)).map((key) => key.slice(link.id.length + 1)) });
    }

    private share(link: Link): void {
        const list = sessionsToShare(this.access.state());
        const text = JSON.stringify(list);
        if (this.sent.get(link) !== text) {
            this.sent.set(link, text);
            link.tell('sessions', { list });
        }
        for (const id of this.followed.get(link)?.keys() ?? []) void this.shareDetail(link, id);
    }

    private follow(link: Link, value: unknown): void {
        const before = this.followed.get(link);
        const wanted = Array.isArray(value) ? value.filter((id) => typeof id === 'string').slice(0, MOST_WATCHED) : [];
        this.followed.set(link, new Map(wanted.map((id): [string, string] => [id, before?.get(id) ?? ''])));
        for (const id of wanted) void this.shareDetail(link, id);
    }

    /** Only what is on the list right now, whatever id the other device names. */
    private async shareDetail(link: Link, id: string): Promise<void> {
        const session = sessionsToShare(this.access.state()).find((entry) => entry.id === id);
        const followed = this.followed.get(link);
        if (!session || !followed?.has(id)) return;
        const mark = `${session.updatedAt} ${session.messageCount} ${session.toolCount} ${session.state}`;
        if (followed.get(id) === mark) return;
        followed.set(id, mark);
        const detail = await this.access.detail(id).catch(() => null);
        // A session that was just started has nothing to read yet.
        if (!detail) return void this.followed.get(link)?.set(id, '');
        if (this.followed.get(link)?.has(id)) link.tell('detail', { session: id, ...detailToShare(detail) });
    }

    private take(link: Link, value: unknown): void {
        const sessions = readShared(value);
        this.forgetSeen(link.id, sessions);
        this.remotes.set(link.id, { sessions, isAway: false });
        if (this.access.isFocused()) this.seeWatched();
        this.publish();
    }

    private takeDetail(link: Link, body: Fields): void {
        const key = remoteKey(link.id, textOf(body.session));
        if (!this.watching.includes(key)) return;
        const detail = readDetail(key, body);
        this.details.delete(key);
        this.details.set(key, detail);
        const oldest = this.details.keys().next().value;
        if (this.details.size > KEPT_DETAILS && oldest !== undefined) this.details.delete(oldest);
        this.access.onDetail(detail);
    }

    private forget(id: string): void {
        this.remotes.delete(id);
        this.forgetSeen(id, []);
        for (const key of [...this.details.keys()]) if (key.startsWith(`${id}/`)) this.details.delete(key);
        this.publish();
    }
}
