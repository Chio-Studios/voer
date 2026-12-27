import type { Order, OrderAnswer } from '../../shared/devices.ts';
import { isFields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

const MOST = 200;
const LONGEST = 2000;

const isOrder = (value: unknown): value is Order => isFields(value) && typeof value.id === 'string' && typeof value.at === 'number' && typeof value.deviceId === 'string' && typeof value.deviceName === 'string' && (value.kind === 'send' || value.kind === 'start') && typeof value.title === 'string' && typeof value.text === 'string';

/** Everything other devices wanted done here. It also recognizes a task that arrives twice. */
export class OrderLog {
    entries: Order[];
    private readonly path: string;
    private readonly onChange: (orders: Order[]) => void;

    constructor(path: string, onChange: (orders: Order[]) => void) {
        this.path = path;
        this.onChange = onChange;
        const saved = readJson(path);
        this.entries = Array.isArray(saved) ? saved.filter(isOrder).slice(0, MOST) : [];
    }

    answerTo(id: string, deviceId: string): OrderAnswer | undefined {
        const order = this.entries.find((entry) => entry.id === id && entry.deviceId === deviceId);
        return order && { ...(order.refusal ? { refusal: order.refusal } : {}), ...(order.session ? { session: order.session } : {}), title: order.title };
    }

    add(order: Order): void {
        this.entries = [{ ...order, text: order.text.slice(0, LONGEST) }, ...this.entries].slice(0, MOST);
        this.onChange(this.entries);
        try {
            writeJson(this.path, this.entries);
        } catch {
            // It is still visible until the next start, and the next task tries again.
        }
    }
}
