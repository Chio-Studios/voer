import { randomUUID } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import type { ClaudeAsking, Device, DeviceFacts, DevicesState, DeviceTest, Pairing, PairingEnd } from '../../shared/devices.ts';
import { MAX_DEVICE_NAME } from '../../shared/devices.ts';
import { system, type System } from '../../shared/platform.ts';
import { t } from '../../texts/index.ts';
import { textOf, type Fields } from '../lib/fields.ts';
import type { Identity } from './certificate.ts';
import { cleanName, readIntroduction, type DeviceStore, type PairedDevice } from './DeviceStore.ts';
import { Link, type DeviceActions, type LinkEnd, type LinkTimes } from './Link.ts';
import { dial, Listener, ownId } from './Listener.ts';
import { nearAddress, ownAddresses, placeText, readPlace, type Place } from './local-net.ts';
import { pair, PairingError, type Introduction } from './pairing.ts';

export interface DeviceTimes extends LinkTimes {
    /** Waits before each further attempt, the last one repeats. */
    retry: number[];
    /** How long someone may pair after the click. */
    window: number;
    pairingStep: number;
    /** How long a success is shown. */
    praise: number;
}

export const DEVICE_TIMES: DeviceTimes = { beat: 10_000, silence: 25_000, hello: 4000, retry: [500, 1000, 2000, 5000, 10_000], window: 120_000, pairingStep: 10_000, praise: 8000 };
/** An update over there is needed first, that takes a while. */
const DIFFERENT_WAITS = 60_000;
const TEST_EVENTS = 3;

/** A topic the devices talk about, on top of the connection itself. */
export interface DeviceTopic {
    actions?: DeviceActions;
    /** Messages nobody has asked for, by name. */
    events?: Record<string, (link: Link, body: Fields) => void>;
    onUp?: (link: Link) => void;
    onDown?: (link: Link) => void;
    /** Unpaired on one of the sides, nothing of it may stay. */
    onForget?: (id: string) => void;
    /** Switched off here. */
    onOff?: () => void;
}

interface DevicesOptions {
    store: DeviceStore;
    onChange: (state: DevicesState) => void;
    asking?: () => ClaudeAsking;
    times?: DeviceTimes;
    /** Tests stay on their own computer. */
    host?: string;
}

/** Finds, keeps and ends the connections to the person's other devices. Without the switch no port is open. */
export class Devices {
    private readonly store: DeviceStore;
    private readonly onChange: (state: DevicesState) => void;
    private readonly asking: () => ClaudeAsking;
    private readonly times: DeviceTimes;
    private readonly host: string;
    private identity: Identity | undefined;
    private own = '';
    private listener: Listener | undefined;
    private readonly links = new Map<string, Link>();
    /** Every open connection, also those that have not said hello yet. */
    private readonly all = new Set<Link>();
    private readonly retries = new Map<string, { attempt: number; timer?: ReturnType<typeof setTimeout> }>();
    private readonly dialing = new Set<string>();
    private readonly different = new Set<string>();
    private pairing: Pairing | null = null;
    private pairingEnd: PairingEnd | null = null;
    private pairingTimer: ReturnType<typeof setTimeout> | undefined;
    private pairingSocket: TLSSocket | undefined;
    private decide: ((isSame: boolean) => void) | undefined;
    private problem: DevicesState['problem'] = null;
    private switching: Promise<void> = Promise.resolve();
    private readonly ticks = new Map<string, number>();
    /** What the others have told about themselves, kept while they are away. */
    readonly facts = new Map<string, DeviceFacts>();
    private readonly topics: DeviceTopic[] = [];
    private readonly actions: DeviceActions = {
        echo: () => ({}),
        test: async (link, body) => {
            for (let round = 0; round < TEST_EVENTS; round++) link.tell('tick', { test: textOf(body.test) });
            return { backMs: await this.roundTrip(link) };
        },
    };

    constructor({ store, onChange, asking = () => ({ how: 'unknown', from: 'claude' }), times = DEVICE_TIMES, host = '0.0.0.0' }: DevicesOptions) {
        this.store = store;
        this.onChange = onChange;
        this.asking = asking;
        this.times = times;
        this.host = host;
    }

    add(topic: DeviceTopic): void {
        this.topics.push(topic);
        Object.assign(this.actions, topic.actions);
    }

    link(id: string): Link | undefined {
        return this.links.get(id);
    }

    connected(): Link[] {
        return [...this.links.values()];
    }

    nameOf(id: string): string {
        return this.store.find(id)?.name ?? '';
    }

    /** Two devices never look the same here, otherwise one could pass for the other. */
    private ownName(id: string, name: string): string {
        const isTaken = [{ id: this.own, name: this.store.name }, ...this.store.devices].some((device) => device.id !== id && device.name.toLowerCase() === name.toLowerCase());
        const mark = ` (${id.slice(0, 6)})`;
        // The master says “this device” when it means its own computer.
        return isTaken || name.toLowerCase() === 'this device' ? name.slice(0, MAX_DEVICE_NAME - mark.length) + mark : name;
    }

    mayWork(id: string): boolean {
        return this.store.find(id)?.mayWork === true;
    }

    allow(id: string, isAllowed: boolean): void {
        const device = this.store.find(id);
        if (!device) return;
        this.store.put({ ...device, mayWork: isAllowed });
        this.publish();
    }

    mayOperate(id: string): boolean {
        const device = this.store.find(id);
        return device?.mayOperate === true && !device.isEnded;
    }

    allowOperating(id: string, isAllowed: boolean): void {
        const device = this.store.find(id);
        if (!device) return;
        this.store.put({ ...device, mayOperate: isAllowed });
        this.publish();
    }

    systemOf(id: string): System | undefined {
        return this.store.find(id)?.system;
    }

    keepFacts(id: string, facts: DeviceFacts): void {
        this.facts.set(id, facts);
        this.publish();
    }

    state(): DevicesState {
        const { store, listener, pairing, pairingEnd, problem } = this;
        return {
            isOn: store.isOn,
            name: store.name,
            addresses: listener ? ownAddresses().map((host) => placeText({ host, port: listener.port })) : [],
            devices: store.devices.map((device) => this.describe(device)).sort((a, b) => a.name.localeCompare(b.name)),
            asking: this.asking(),
            pairing,
            pairingEnd,
            problem: problem ?? (store.isSaved ? null : 'save'),
        };
    }

    private describe({ id, name, system, lastSeenAt, address, port, isEnded, mayWork, mayOperate }: PairedDevice): Device {
        const state = this.links.has(id) ? 'connected' : isEnded ? 'ended' : this.different.has(id) ? 'differs' : 'away';
        return { id, name, system, state, lastSeenAt, address: address && placeText({ host: address, port }), mayWork: mayWork === true, mayOperate: mayOperate === true, ...(this.facts.has(id) ? { facts: this.facts.get(id) } : {}) };
    }

    start(): Promise<void> {
        return this.turn(() => (this.store.isOn ? this.open() : undefined));
    }

    stop(): Promise<void> {
        return this.turn(() => this.shut());
    }

    switch(isOn: boolean): Promise<void> {
        this.store.isOn = isOn;
        this.store.save();
        return this.turn(() => (isOn ? this.open() : this.shut()));
    }

    rename(name: string): void {
        this.store.name = cleanName(name, system());
        this.store.save();
        for (const link of this.links.values()) link.tell('name', { name: this.store.name });
        this.publish();
    }

    /** The computer was asleep: what looks connected is asked, everything else is tried right away. */
    wake(): void {
        for (const link of this.all) link.check();
        for (const { id } of this.store.devices) this.retryNow(id);
    }

    /** One after the other, otherwise switching quickly would leave a port open. */
    private turn(work: () => Promise<void> | void): Promise<void> {
        this.switching = this.switching.then(work).catch(() => undefined).then(() => this.publish());
        return this.switching;
    }

    private async open(): Promise<void> {
        if (this.listener) return;
        this.problem = null;
        try {
            this.identity = await this.store.identity();
            this.own = ownId(this.identity);
        } catch {
            this.problem = 'key';
            return;
        }
        const listener = new Listener(this.identity, (socket, id) => this.welcome(socket, id));
        try {
            await listener.open(this.store.port, this.host);
        } catch {
            listener.close();
            this.problem = 'port';
            return;
        }
        this.listener = listener;
        if (this.store.port !== listener.port) {
            this.store.port = listener.port;
            this.store.save();
        }
        for (const { id } of this.store.devices) this.retryNow(id);
    }

    private shut(): void {
        this.endPairing(null);
        this.listener?.close();
        this.listener = undefined;
        this.problem = null;
        for (const id of [...this.retries.keys()]) this.forgetRetry(id);
        for (const link of [...this.all]) link.close();
        for (const topic of this.topics) topic.onOff?.();
    }

    private readonly introduction = (): Introduction => ({ name: this.store.name, system: system(), port: this.listener?.port ?? this.store.port });

    private publish(): void {
        this.onChange(this.state());
    }

    /* Connecting */

    /** Someone has connected and proven a key. Whoever is not known gets no word, only a closed door. */
    private welcome(socket: TLSSocket, id: string): void {
        const known = this.store.find(id);
        if (!this.listener || id === this.own) return void socket.destroy();
        // A device that was unpaired only over there is still known here, it may pair again.
        if (this.pairing?.phase === 'open' && !this.links.has(id)) return void this.runPairing(socket, id, false);
        if (known && !known.isEnded) this.adopt(socket, id, false);
        else socket.destroy();
    }

    private adopt(socket: TLSSocket, id: string, isDialer: boolean): Link {
        const told = this.store.name;
        const link: Link = new Link(socket, {
            id,
            isDialer,
            introduction: this.introduction,
            readIntroduction,
            actions: this.actions,
            mayAsk: (from) => this.store.find(id) !== undefined && this.links.get(id) === from,
            times: this.times,
            onUp: (up, introduction) => {
                this.up(up, introduction);
                // Renamed after the hello: the connection that has heard of it may just have been given up for this one.
                if (this.store.name !== told) up.tell('name', { name: this.store.name });
            },
            onEvent: (from, name, body) => this.hear(from, name, body),
            onDown: (down, end) => this.down(down, end),
        });
        this.all.add(link);
        return link;
    }

    private up(link: Link, introduction: Introduction): void {
        const device = this.store.find(link.id);
        const current = this.links.get(link.id);
        if (!device) return link.close();
        if (current && current.isDialer !== link.isDialer) {
            // Both have called at the same time. Both keep the call of the one with the smaller id.
            const isOurs = this.own < link.id;
            if (current.isDialer === isOurs) {
                current.check();
                return link.close();
            }
        }
        this.links.set(link.id, link);
        current?.close();
        this.different.delete(link.id);
        this.forgetRetry(link.id);
        this.store.put({ ...device, ...introduction, name: this.ownName(link.id, introduction.name), address: link.address, lastSeenAt: Date.now() });
        for (const topic of this.topics) topic.onUp?.(link);
        this.publish();
    }

    private down(link: Link, end: LinkEnd): void {
        this.all.delete(link);
        const device = this.store.find(link.id);
        const wasCurrent = this.links.get(link.id) === link;
        if (wasCurrent) this.links.delete(link.id);
        if (wasCurrent) for (const topic of this.topics) topic.onDown?.(link);
        if (!device) return;
        if (end === 'unpaired') for (const topic of this.topics) topic.onForget?.(link.id);
        if (end === 'differs') this.different.add(link.id);
        if (end === 'unpaired') this.forgetRetry(link.id);
        if (wasCurrent || end === 'unpaired') this.store.put({ ...device, ...(wasCurrent ? { lastSeenAt: link.heardAt } : {}), ...(end === 'unpaired' ? { isEnded: true } : {}) });
        this.retryLater(link.id);
        this.publish();
    }

    private hear(link: Link, name: string, body: Fields): void {
        if (this.links.get(link.id) !== link) return;
        const device = this.store.find(link.id);
        for (const topic of this.topics) if (topic.events && Object.hasOwn(topic.events, name)) topic.events[name]?.(link, body);
        if (name === 'tick') {
            const test = textOf(body.test);
            const count = this.ticks.get(test);
            if (count !== undefined) this.ticks.set(test, count + 1);
        } else if (name === 'name' && device) {
            this.store.put({ ...device, name: this.ownName(link.id, cleanName(body.name, device.system)) });
            this.publish();
        }
    }

    private mayCall(id: string): boolean {
        const device = this.store.find(id);
        // Meanwhile a call of its own would only get in the way of the pairing.
        const isPairing = this.pairing !== null && this.pairing.phase !== 'open';
        return this.listener !== undefined && !isPairing && device !== undefined && !device.isEnded && !this.links.has(id);
    }

    private forgetRetry(id: string): void {
        clearTimeout(this.retries.get(id)?.timer);
        this.retries.delete(id);
    }

    private retryNow(id: string): void {
        this.forgetRetry(id);
        if (this.mayCall(id)) void this.call(id);
    }

    private retryLater(id: string): void {
        if (!this.mayCall(id) || this.dialing.has(id)) return;
        const attempt = this.retries.get(id)?.attempt ?? 0;
        this.forgetRetry(id);
        const { retry } = this.times;
        const wait = this.different.has(id) ? DIFFERENT_WAITS : (retry[Math.min(attempt, retry.length - 1)] ?? 0);
        // Not all at the same moment, otherwise two devices keep calling each other at once.
        const timer = setTimeout(() => void this.call(id), wait * (1 + Math.random() / 2));
        this.retries.set(id, { attempt: attempt + 1, timer });
    }

    private async call(id: string): Promise<void> {
        const device = this.store.find(id);
        if (!device || !this.identity || this.dialing.has(id) || !this.mayCall(id)) return;
        this.dialing.add(id);
        const { address, port, typed } = device;
        const places: Place[] = [...(address ? [{ host: address, port }] : []), ...(typed && typed.host !== address ? [{ host: typed.host, port }] : [])];
        let isAdopted = false;
        for (const place of places) {
            const found = await this.reach(place);
            if (!found) continue;
            // Another device may have this address by now.
            if (found.id === id && this.mayCall(id)) {
                isAdopted = true;
                this.dialing.delete(id);
                this.adopt(found.socket, id, true);
                break;
            }
            found.socket.destroy();
        }
        this.dialing.delete(id);
        if (!isAdopted) this.retryLater(id);
    }

    private async reach({ host, port }: Place): Promise<{ socket: TLSSocket; id: string } | undefined> {
        const address = await nearAddress(host);
        if (!address || !this.identity) return undefined;
        return dial(this.identity, address, port).catch(() => undefined);
    }

    /* Pairing */

    /** For two minutes one other device may pair with this one. */
    openPairing(): void {
        if (!this.listener) return;
        this.endPairing(null);
        this.pairing = { phase: 'open', until: Date.now() + this.times.window };
        this.pairingTimer = setTimeout(() => this.endPairing('late'), this.times.window);
        this.publish();
    }

    /** Returns as soon as someone answers there, the rest takes as long as the two persons need. */
    async pairWith(address: string): Promise<void> {
        const place = readPlace(address);
        if (!place) throw new Error(t.devices.thisIsNoAddress);
        if (!this.listener) return;
        this.endPairing(null);
        const attempt: Pairing = { phase: 'connecting' };
        this.pairing = attempt;
        this.publish();
        const found = await this.reach(place);
        if (this.pairing !== attempt) return void found?.socket.destroy();
        if (!found) return this.endPairing('unreachable');
        if (found.id === this.own) {
            found.socket.destroy();
            return this.endPairing('self');
        }
        // Already connected, so nothing has to be agreed on again.
        if (this.links.has(found.id)) {
            found.socket.destroy();
            return this.endPairing('found');
        }
        const known = this.store.find(found.id);
        if (known && !known.isEnded) return this.reconnect(attempt, found, place);
        void this.runPairing(found.socket, found.id, true, place);
    }

    /** Known already, perhaps only its address is new. If it has forgotten this device, both agree on a code again. */
    private async reconnect(attempt: Pairing, { socket, id }: { socket: TLSSocket; id: string }, place: Place): Promise<void> {
        if (await this.adopt(socket, id, true).outcome) {
            const device = this.store.find(id);
            if (device) this.store.put({ ...device, typed: place });
            if (this.pairing === attempt) this.endPairing('found');
            return;
        }
        if (this.pairing !== attempt) return;
        if (this.links.has(id)) return this.endPairing('found');
        const again = await this.reach(place);
        if (this.pairing !== attempt) return void again?.socket.destroy();
        if (again?.id !== id) {
            again?.socket.destroy();
            return this.endPairing('unreachable');
        }
        void this.runPairing(again.socket, id, true, place);
    }

    confirmPairing(code: string): void {
        if (this.pairing?.phase !== 'compare' || this.pairing.code !== code) return;
        this.pairing = { phase: 'waiting', code: this.pairing.code };
        this.decide?.(true);
        this.decide = undefined;
        this.publish();
    }

    cancelPairing(): void {
        if (this.pairing) this.endPairing('cancelled');
    }

    private endPairing(end: PairingEnd | null): void {
        clearTimeout(this.pairingTimer);
        const { decide, pairingSocket } = this;
        this.decide = undefined;
        this.pairing = null;
        this.pairingEnd = end;
        this.pairingSocket = undefined;
        // While a decision is open, saying no still reaches the other device.
        if (decide) decide(false);
        else if (end !== 'paired') pairingSocket?.destroy();
        if (end === 'paired' || end === 'found') this.pairingTimer = setTimeout(() => this.endPairing(null), this.times.praise);
        for (const { id } of this.store.devices) if (!this.retries.has(id)) this.retryLater(id);
        this.publish();
    }

    private async runPairing(socket: TLSSocket, id: string, isDialer: boolean, typed?: Place): Promise<void> {
        if (!this.identity || this.pairingSocket) return void socket.destroy();
        const address = (socket.remoteAddress ?? '').replace(/^::ffff:/i, '');
        this.pairingSocket = socket;
        const isCurrent = () => this.pairingSocket === socket;
        let hasCode = false;
        try {
            const introduction = await pair({
                socket,
                isDialer,
                own: this.own,
                other: id,
                introduction: this.introduction,
                readIntroduction,
                stepTakes: this.times.pairingStep,
                personTakes: this.times.window,
                ask: (code) => {
                    if (!isCurrent()) return Promise.resolve(false);
                    hasCode = true;
                    clearTimeout(this.pairingTimer);
                    this.pairingTimer = setTimeout(() => this.endPairing('late'), this.times.window);
                    this.pairing = { phase: 'compare', code };
                    this.publish();
                    return new Promise((resolve) => (this.decide = resolve));
                },
            });
            if (!isCurrent()) return;
            this.store.put({ ...introduction, name: this.ownName(id, introduction.name), id, address, lastSeenAt: Date.now(), ...(typed ? { typed } : {}) });
            // Unpaired only over there, this side still remembers what was allowed before.
            for (const topic of this.topics) topic.onForget?.(id);
            this.endPairing('paired');
        } catch (error) {
            if (!isCurrent()) return;
            // Without a code nothing was given away yet, so the door stays open for the right device.
            if (!isDialer && !hasCode) return void (this.pairingSocket = undefined);
            this.endPairing(!hasCode ? 'refused' : error instanceof PairingError ? error.end : 'broken');
        }
    }

    /** Applies at once. The other device hears about it if it is there, otherwise it finds a closed door. */
    unpair(id: string): void {
        const link = this.links.get(id);
        this.store.remove(id);
        this.forgetRetry(id);
        this.different.delete(id);
        if (!this.pairing) this.endPairing(null);
        link?.close('unpaired');
        // Two connections can just be crossing, and the other device may only be listening to this one.
        for (const other of [...this.all]) if (other.id === id) other.close('unpaired');
        this.links.delete(id);
        this.facts.delete(id);
        for (const topic of this.topics) topic.onForget?.(id);
        this.publish();
    }

    /* Asking */

    private async roundTrip(link: Link): Promise<number> {
        const start = performance.now();
        await link.ask('echo');
        return performance.now() - start;
    }

    /** There and back in both directions, and messages nobody has asked for. */
    async test(id: string): Promise<DeviceTest> {
        let link = this.links.get(id);
        if (!link) throw new Error(t.devices.notConnected);
        while (link) {
            const result = await this.tryOut(link).catch(() => undefined);
            if (result) return result;
            link = await this.successor(link);
        }
        throw new Error(t.devices.noAnswer);
    }

    /** If both have called at the same moment, one of the two connections is given up, also while something is asked on it. */
    private async successor(given: Link): Promise<Link | undefined> {
        const next = this.links.get(given.id) ?? [...this.all].find((link) => link.id === given.id);
        return next && next !== given && (await next.outcome) ? next : undefined;
    }

    private async tryOut(link: Link): Promise<DeviceTest> {
        const test = randomUUID();
        this.ticks.set(test, 0);
        try {
            const thereMs = await this.roundTrip(link);
            const { backMs } = await link.ask('test', { test });
            return { thereMs, backMs: Number(backMs) || 0, events: this.ticks.get(test) ?? 0, expected: TEST_EVENTS };
        } finally {
            this.ticks.delete(test);
        }
    }
}
