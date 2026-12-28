import type { Order, OrderAnswer } from '../../shared/devices.ts';
import type { Outcome } from './Outbox.ts';
import { isFields, textOf } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

/** Per device, so that none can push out what came from another. */
const MOST = 300;
const MOST_KNOWN = 5000;
/** As many as the interface shows. */
const SHOWN = 50;
const OFTEN = 20;

const isOrder = (value: unknown): value is Order => isFields(value) && typeof value.id === 'string' && typeof value.at === 'number' && typeof value.deviceId === 'string' && typeof value.deviceName === 'string' && (value.kind === 'send' || value.kind === 'start') && typeof value.title === 'string' && typeof value.text === 'string';

/** Everything other devices wanted done here, in full. It also recognizes a task that arrives twice. */
export class OrderLog {
    private entries: Order[];
    /** Answers to tasks that were accepted, by device and id. They stay longer than the entries. */
    private readonly known: Map<string, OrderAnswer>;
    private readonly path: string;
    private readonly onChange: (orders: Order[]) => void;

    constructor(path: string, onChange: (orders: Order[]) => void) {
        this.path = path;
        this.onChange = onChange;
        const saved = readJson(path);
        const { orders, known } = isFields(saved) ? saved : {};
        // What was still waiting when the app ended was never sent.
        this.entries = (Array.isArray(orders) ? orders.filter(isOrder) : []).map((order) => (order.state === 'waiting' ? { ...order, state: 'dropped' } : order));
        this.known = new Map((Array.isArray(known) ? known.filter(isFields) : []).map((entry) => [textOf(entry.key), { session: textOf(entry.session), title: textOf(entry.title) }]));
    }

    get shown(): Order[] {
        return this.entries.slice(0, SHOWN);
    }

    answerTo(id: string, deviceId: string): OrderAnswer | undefined {
        return this.known.get(`${deviceId}/${id}`);
    }

    /** Repeated refusals become one entry with a number. `true` if there is something new to tell the person. */
    add(order: Order): boolean {
        const before = order.refusal && this.entries.find((entry) => entry.deviceId === order.deviceId && entry.kind === order.kind && entry.refusal === order.refusal && entry.session === order.session);
        const own = this.entries.filter((entry) => entry.deviceId === order.deviceId && entry !== before);
        const tooOld = new Set(own.slice(MOST - 1));
        this.entries = [before ? { ...order, count: (before.count ?? 1) + 1 } : order, ...this.entries.filter((entry) => entry !== before && !tooOld.has(entry))];
        if (!order.refusal) {
            this.known.set(`${order.deviceId}/${order.id}`, { ...(order.session ? { session: order.session } : {}), title: order.title });
            const oldest = this.known.keys().next().value;
            if (this.known.size > MOST_KNOWN && oldest !== undefined) this.known.delete(oldest);
        }
        // The number goes up in any case, but whoever keeps asking must not keep the disk and the interface busy.
        const count = (before?.count ?? 0) + 1;
        if (!before || count < OFTEN || count % OFTEN === 0) this.keep();
        return !before;
    }

    /** A waiting task has gone in, or never will. */
    settle(id: string, outcome: Outcome): void {
        this.entries = this.entries.map((entry) => {
            if (entry.id !== id || entry.refusal) return entry;
            const { state: _state, ...rest } = entry;
            return outcome === 'sent' ? rest : { ...rest, state: outcome };
        });
        this.keep();
    }

    private keep(): void {
        this.onChange(this.shown);
        try {
            writeJson(this.path, { orders: this.entries, known: [...this.known].map(([key, { session, title }]) => ({ key, session, title })) });
        } catch {
            // It is still visible until the next start, and the next task tries again.
        }
    }
}
