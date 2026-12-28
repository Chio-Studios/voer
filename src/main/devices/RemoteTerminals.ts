import type { Events } from '../../shared/api.ts';
import { MOST_FILE_SIZE, type OrderAnswer } from '../../shared/devices.ts';
import type { System } from '../../shared/platform.ts';
import { pieces, type TerminalSize } from '../../shared/terminal.ts';
import { t } from '../../texts/index.ts';
import { textOf, type Fields } from '../lib/fields.ts';
import { asPaste } from '../claude/terminals.ts';
import type { Devices } from './Devices.ts';
import type { Link } from './Link.ts';

const LONGEST_INPUT = 16_000;
const MOST_INPUT = 1_000_000;
const FILE_PART = 256_000;
/** Claude Code needs a moment until pasted text is in the input. */
const PASTE_TAKES = 250;
const LONGEST_MODES = 2000;
/** Four times what a device sends without being asked to go on. Whoever sends more does not keep to it. */
const MOST_UNDRAWN = 1_000_000;
/** Starting Claude over there takes a moment. */
const START_TAKES = 20_000;

type Emit = <K extends 'terminalData' | 'terminalReset' | 'terminalSize' | 'terminalExit'>(name: K, payload: Events[K]) => void;

interface Shown extends TerminalSize {
    /** The other device has begun to draw it. */
    isLive: boolean;
    /** The connection broke before the other device could say whether it has started. */
    isStartOpen?: boolean;
    /** Counts the characters that have come, and what of them the interface has not drawn yet. */
    got: number;
    drawn: number;
    waiting: { got: number; end: number }[];
}

function placeOf(id: string): { deviceId: string; view: string } {
    const cut = id.indexOf('/');
    return { deviceId: id.slice(0, cut), view: id.slice(cut + 1) };
}

/** The terminals of other devices that are visible here. After a broken connection they are drawn again by themselves. */
export class RemoteTerminals {
    private readonly devices: Devices;
    private readonly emit: Emit;
    private readonly shown = new Map<string, Shown>();

    constructor(devices: Devices, emit: Emit) {
        this.devices = devices;
        this.emit = emit;
        devices.add({
            events: {
                facts: (link, body) => body.mayOperate === true && this.again(link),
                'terminal-reset': (link, body) => this.reset(link, body),
                'terminal-size': (link, { view, cols, rows, isForeign }) => {
                    const id = `${link.id}/${textOf(view)}`;
                    if (this.shown.get(id)?.isLive && isSize(cols) && isSize(rows)) emit('terminalSize', { id, cols, rows, isForeign: isForeign === true });
                },
                'terminal-output': (link, body) => this.take(link, body),
                'terminal-exit': (link, { view }) => {
                    const id = `${link.id}/${textOf(view)}`;
                    if (this.shown.has(id)) emit('terminalExit', { id });
                },
                'terminal-gone': (link, { view }) => this.rest((id) => id === `${link.id}/${textOf(view)}`),
            },
            onUp: (link) => this.rest((id) => id.startsWith(`${link.id}/`)),
            onDown: (link) => this.rest((id) => id.startsWith(`${link.id}/`)),
            onForget: (id) => {
                for (const key of [...this.shown.keys()]) if (key.startsWith(`${id}/`)) this.shown.delete(key);
            },
        });
    }

    /** Draws it from the beginning. Without a connection it waits for the next one. */
    async open(id: string, cols: number, rows: number): Promise<void> {
        this.shown.set(id, { cols, rows, isLive: false, got: 0, drawn: 0, waiting: [] });
        await this.ask(id, true);
    }

    private async ask(id: string, isStart: boolean): Promise<void> {
        const { deviceId, view } = placeOf(id);
        const [link, size] = [this.devices.link(deviceId), this.shown.get(id)];
        if (!link || !size) return;
        const answer: Fields = await link.ask('terminal-watch', { view, cols: size.cols, rows: size.rows, isStart }, START_TAKES).catch(() => ({ refusal: 'failed' }));
        const [current, shown] = [this.devices.link(deviceId), this.shown.get(id)];
        if (!shown) return;
        // Two connections can cross right after pairing, then the question went down with the one that was given up.
        if (current && current !== link) return this.ask(id, isStart);
        if (!current) return void (shown.isStartOpen = isStart);
        shown.isStartOpen = false;
        const refusal = textOf(answer.refusal);
        if (refusal === 'many') throw new Error(t.devices.tooManyWindows);
        if (refusal && refusal !== 'forbidden') throw new Error(t.devices.windowFailed);
        if (!refusal && answer.isRunning !== true) this.emit('terminalExit', { id });
    }

    /** Connected again, or allowed again. */
    private again(link: Link): void {
        for (const [id, { isLive, isStartOpen }] of this.shown) if (!isLive && id.startsWith(`${link.id}/`)) void this.ask(id, isStartOpen === true).catch(() => undefined);
    }

    private rest(isMeant: (id: string) => boolean): void {
        for (const [id, shown] of this.shown) if (isMeant(id)) shown.isLive = false;
    }

    leave(id: string): void {
        const { deviceId, view } = placeOf(id);
        if (this.shown.delete(id)) this.devices.link(deviceId)?.tell('terminal-leave', { view });
    }

    write(id: string, data: string): void {
        const { deviceId, view } = placeOf(id);
        const link = this.devices.link(deviceId);
        if (!link || !this.shown.get(id)?.isLive || data.length > MOST_INPUT) return;
        for (const piece of pieces(data, LONGEST_INPUT)) link.tell('terminal-type', { view, data: piece });
    }

    /** Text for Claude over there. `false` if its window is not open here. */
    insert(id: string, text: string): boolean {
        const { deviceId } = placeOf(id);
        if (!this.devices.link(deviceId) || !this.shown.get(id)?.isLive) return false;
        this.write(id, asPaste(text));
        return true;
    }

    send(id: string, text: string): boolean {
        if (!this.insert(id, text)) return false;
        setTimeout(() => this.write(id, '\r'), PASTE_TAKES);
        return true;
    }

    resize(id: string, cols: number, rows: number): void {
        const shown = this.shown.get(id);
        if (!shown) return;
        [shown.cols, shown.rows] = [cols, rows];
        const { deviceId, view } = placeOf(id);
        this.devices.link(deviceId)?.tell('terminal-fit', { view, cols, rows });
    }

    private reset(link: Link, { view, windowsBuild, modes }: Fields): void {
        const id = `${link.id}/${textOf(view)}`;
        const shown = this.shown.get(id);
        if (!shown) return;
        shown.isLive = true;
        shown.waiting = [];
        shown.drawn = shown.got;
        this.emit('terminalReset', { id, windowsBuild: typeof windowsBuild === 'number' ? windowsBuild : 0 });
        const wanted = textOf(modes).slice(0, LONGEST_MODES);
        if (wanted) this.emit('terminalData', { id, data: wanted, isReplay: true });
    }

    private take(link: Link, { view, data, end, isReplay }: Fields): void {
        const id = `${link.id}/${textOf(view)}`;
        const [shown, text] = [this.shown.get(id), textOf(data)];
        if (!shown?.isLive || typeof end !== 'number') return;
        shown.got += text.length;
        shown.waiting.push({ got: shown.got, end });
        if (shown.got - shown.drawn > MOST_UNDRAWN) {
            this.leave(id);
            return this.emit('terminalExit', { id });
        }
        this.emit('terminalData', { id, data: text, got: shown.got, ...(isReplay === true ? { isReplay } : {}) });
    }

    /** Only what is on the screen counts as arrived, otherwise a flood would pile up in the interface. */
    drawn(id: string, got: number): void {
        const shown = this.shown.get(id);
        if (!shown || !(got > shown.drawn)) return;
        shown.drawn = Math.min(got, shown.got);
        const done = shown.waiting.filter((entry) => entry.got <= got);
        shown.waiting = shown.waiting.slice(done.length);
        const { deviceId, view } = placeOf(id);
        const upTo = done.at(-1)?.end;
        if (upTo !== undefined) this.devices.link(deviceId)?.tell('terminal-seen', { view, upTo });
    }

    /** One part after the other, so that typing gets through in between. */
    async sendFile(id: string, name: string, data: Uint8Array): Promise<{ path: string; system: System }> {
        const { deviceId } = placeOf(id);
        if (data.length > MOST_FILE_SIZE) throw new Error(t.devices.fileTooLarge(name));
        const link = this.devices.link(deviceId);
        if (!link) throw new Error(t.devices.notConnected);
        try {
            return await this.copy(link, name, data).catch((error: unknown) => {
                // The connection was replaced by another one in the middle of it, then it starts over there once.
                const next = this.devices.link(deviceId);
                return next && next !== link ? this.copy(next, name, data) : Promise.reject(error);
            });
        } catch {
            throw new Error(t.devices.fileFailed(name));
        }
    }

    private async copy(link: Link, name: string, data: Uint8Array): Promise<{ path: string; system: System }> {
        const { file } = await link.ask('file-begin', { name, size: data.length });
        let path = '';
        for (let from = 0; !path && from <= data.length; from += FILE_PART) {
            const answer = await link.ask('file-part', { file, data: Buffer.from(data.subarray(from, from + FILE_PART)).toString('base64') });
            path = textOf(answer.path);
        }
        // It goes into a terminal, so nothing in it may be a key.
        if (!path || /\p{Cc}/u.test(path)) throw new Error('no path');
        return { path, system: this.devices.systemOf(link.id) ?? 'mac' };
    }

    /** A new window in a project over there. */
    async start(deviceId: string, project: string): Promise<OrderAnswer> {
        const answer = await this.devices.link(deviceId)?.ask('window-open', { project }, START_TAKES).catch(() => ({ refusal: 'failed' }) as Fields);
        if (!answer) return { refusal: 'away' };
        if (answer.refusal) return { refusal: answer.refusal === 'project' ? 'project' : 'failed' };
        return /^[\w-]{1,80}$/.test(textOf(answer.session)) ? { session: textOf(answer.session) } : { refusal: 'failed' };
    }
}

const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 1000;
