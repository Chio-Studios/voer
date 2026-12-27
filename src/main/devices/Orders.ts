import { randomUUID } from 'node:crypto';
import type { DeviceFacts, Order, OrderAnswer, OrderRefusal, SharedProject } from '../../shared/devices.ts';
import type { OpenTerminal, Project, SessionSummary } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import type { Devices } from './Devices.ts';
import type { Link } from './Link.ts';
import type { OrderLog } from './order-log.ts';

const LONGEST = 20_000;
const MOST_PROJECTS = 200;
/** Whoever has just typed there should not have their text sent along. */
const HANDS_OFF = 20_000;
/** Starting a session over there takes a moment. */
const ANSWER_TAKES = 20_000;
const ID = /^[\w-]{1,80}$/;
const REFUSALS: OrderRefusal[] = ['forbidden', 'empty', 'gone', 'asks', 'outside', 'typing', 'open', 'project', 'failed', 'unsure', 'away'];

export interface OrderAccess {
    sessions: () => SessionSummary[];
    terminals: () => OpenTerminal[];
    projects: () => Project[];
    touchedAt: (terminalId: string) => number;
    /** Into the input and sent, as soon as Claude Code is ready there. */
    deliver: (terminal: OpenTerminal, text: string, isSent: boolean) => void;
    /** Starts Claude in this project without a window having to be visible. */
    start: (project: string, text: string, isSent: boolean) => OpenTerminal;
    abilities: () => Pick<DeviceFacts, 'unreal' | 'hasSimulator'>;
    isUnreal: (project: string) => boolean;
    onOrder: (order: Order) => void;
}

function readProjects(value: unknown): SharedProject[] {
    if (!Array.isArray(value)) return [];
    return value.slice(0, MOST_PROJECTS).filter(isFields).flatMap((entry) => (textOf(entry.path) ? [{ path: textOf(entry.path).slice(0, 1000), name: textOf(entry.name).slice(0, 200), github: textOf(entry.github).slice(0, 200), branch: textOf(entry.branch).slice(0, 200), isUnreal: entry.isUnreal === true }] : []));
}

const readFacts = (body: Fields): DeviceFacts => ({
    unreal: Array.isArray(body.unreal) ? body.unreal.filter((version) => typeof version === 'string' && /^\d+\.\d+$/.test(version)).slice(0, 20) : [],
    hasSimulator: body.hasSimulator === true,
    projects: readProjects(body.projects),
    mayWork: body.mayWork === true,
});

function readAnswer(body: Fields): OrderAnswer {
    const refusal = body.refusal === undefined ? undefined : (REFUSALS.find((known) => known === body.refusal) ?? 'failed');
    const session = textOf(body.session);
    return { ...(refusal ? { refusal } : {}), ...(ID.test(session) ? { session } : {}), title: textOf(body.title).slice(0, 200) };
}

/**
 * Tasks between devices. There are exactly two: a prompt to an open session and a new session in a known project.
 * The device that receives them decides everything, whatever the other one believes to be allowed.
 */
export class Orders {
    private readonly devices: Devices;
    private readonly log: OrderLog;
    private readonly access: OrderAccess;
    private readonly told = new WeakMap<Link, string>();
    /** The same task again after a broken connection keeps its id, so that it is never carried out twice. */
    private readonly unsure = new Map<string, string>();

    constructor(devices: Devices, log: OrderLog, access: OrderAccess) {
        this.devices = devices;
        this.log = log;
        this.access = access;
        devices.add({
            actions: {
                send: (link, body) => ({ ...this.receive(link, body, 'send') }),
                start: (link, body) => ({ ...this.receive(link, body, 'start') }),
            },
            events: { facts: (link, body) => devices.keepFacts(link.id, readFacts(body)) },
            onUp: (link) => this.tellFacts(link),
        });
    }

    /** Projects, abilities or a permission may have changed. */
    changed(): void {
        for (const link of this.devices.connected()) this.tellFacts(link);
    }

    private tellFacts(link: Link): void {
        const projects = this.access.projects().slice(0, MOST_PROJECTS).map(({ path, name, github, branch }): SharedProject => ({ path, name, github, branch, isUnreal: this.access.isUnreal(path) }));
        const facts: DeviceFacts = { ...this.access.abilities(), projects, mayWork: this.devices.mayWork(link.id) };
        const text = JSON.stringify(facts);
        if (this.told.get(link) === text) return;
        this.told.set(link, text);
        link.tell('facts', { ...facts });
    }

    /* Here, for others */

    private receive(link: Link, body: Fields, kind: Order['kind']): OrderAnswer {
        const id = textOf(body.order);
        if (!ID.test(id)) return { refusal: 'failed' };
        const known = this.log.answerTo(id, link.id);
        if (known) return known;
        const text = textOf(body.text).trim();
        const answer = this.carryOut(link, kind, kind === 'send' ? textOf(body.session) : textOf(body.project), text, body);
        const order: Order = { id, at: Date.now(), deviceId: link.id, deviceName: this.devices.nameOf(link.id), kind, title: answer.title ?? '', text, ...(answer.session ? { session: answer.session } : {}), ...(answer.refusal ? { refusal: answer.refusal } : {}) };
        this.log.add(order);
        this.access.onOrder(order);
        return answer;
    }

    private carryOut(link: Link, kind: Order['kind'], target: string, text: string, { submit, extra }: Fields): OrderAnswer {
        if (!this.devices.mayWork(link.id)) return { refusal: 'forbidden' };
        if (text.length > LONGEST) return { refusal: 'failed' };
        // With the name in front it is always a message: `/` and `!` at the beginning would be commands for Claude Code.
        const message = text && t.sessions.fromDevice(this.devices.nameOf(link.id), text);
        try {
            return kind === 'send' ? this.send(target, message, submit !== false) : this.start(target, message, submit !== false, extra === true);
        } catch {
            return { refusal: 'failed' };
        }
    }

    private send(target: string, message: string, isSent: boolean): OrderAnswer {
        const session = this.access.sessions().find((entry) => entry.id === target && entry.state !== 'ended' && !entry.lead);
        const terminal = this.access.terminals().find((entry) => entry.id === session?.terminalId);
        if (!session || terminal?.role === 'master') return { refusal: 'gone' };
        const place = { session: session.id, title: session.title };
        if (!message) return { ...place, refusal: 'empty' };
        if (!terminal) return { ...place, refusal: 'outside' };
        if (session.state === 'asks' || session.hasOpenQuestion) return { ...place, refusal: 'asks' };
        if (Date.now() - this.access.touchedAt(terminal.id) < HANDS_OFF) return { ...place, refusal: 'typing' };
        this.access.deliver(terminal, message, isSent);
        return place;
    }

    private start(target: string, message: string, isSent: boolean, isExtra: boolean): OrderAnswer {
        const project = this.access.projects().find((entry) => entry.path === target);
        if (!project) return { refusal: 'project' };
        const windows = this.access.terminals().filter((entry) => entry.kind === 'claude' && entry.role !== 'master' && (entry.project ?? entry.cwd) === project.path);
        const open = isExtra ? undefined : this.access.sessions().find((session) => session.state !== 'ended' && windows.some((entry) => entry.sessionId === session.id));
        if (open) return { refusal: 'open', session: open.id, title: open.title };
        const terminal = this.access.start(project.path, message, isSent && message !== '');
        return { ...(terminal.sessionId ? { session: terminal.sessionId } : {}), title: project.name };
    }

    /* There, for the person or the master here */

    sendTo(deviceId: string, session: string, text: string, submit = true): Promise<OrderAnswer> {
        return this.order(deviceId, 'send', { session, text, submit });
    }

    startOn(deviceId: string, project: string, text: string, { submit = true, extra = false } = {}): Promise<OrderAnswer> {
        return this.order(deviceId, 'start', { project, text, submit, extra });
    }

    private async order(deviceId: string, kind: Order['kind'], body: Fields): Promise<OrderAnswer> {
        const link = this.devices.link(deviceId);
        if (!link) return { refusal: 'away' };
        if (textOf(body.text).length > LONGEST) return { refusal: 'failed' };
        const same = JSON.stringify([deviceId, kind, body]);
        const id = this.unsure.get(same) ?? randomUUID();
        this.unsure.delete(same);
        try {
            return readAnswer(await link.ask(kind, { ...body, order: id }, ANSWER_TAKES));
        } catch (error) {
            // An older version over there does not know tasks yet.
            if (error instanceof Error && error.message === 'unknown') return { refusal: 'forbidden' };
            this.unsure.set(same, id);
            return { refusal: 'unsure' };
        }
    }
}
