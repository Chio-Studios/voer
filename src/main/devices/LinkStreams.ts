import { randomUUID } from 'node:crypto';
import { Duplex } from 'node:stream';
import { textOf, type Fields } from '../lib/fields.ts';
import type { Devices } from './Devices.ts';
import type { Link } from './Link.ts';

const PIECE = 16_000;
/**
 * So much of one stream may be on its way. All together it was measured to be up to 1.6 times the sum, and that has to stay
 * well below the 8 MB after which a connection gives up, because the terminals go over it as well.
 */
const WINDOW = 32_000;
export const MOST_STREAMS = 64;
const OPEN_TAKES = 10_000;
/** A page asks for many files at once, the other device only answers so many questions at the same time. */
const OPENED_AT_ONCE = 8;

/** One connection inside of the connection between two devices. */
class LinkStream extends Duplex {
    private readonly link: Link;
    private readonly id: string;
    private readonly onGone: () => void;
    private unseen = 0;
    private owed = 0;
    private isEnded = false;
    private rest: { data: Buffer; done: (error?: Error | null) => void } | undefined;

    constructor(link: Link, id: string, onGone: () => void) {
        super({ allowHalfOpen: true });
        this.link = link;
        this.id = id;
        this.onGone = onGone;
        // Without a listener a broken connection would end the app. Whoever uses the stream hears of it as well.
        this.on('error', () => undefined);
    }

    override _write(chunk: Buffer, _encoding: BufferEncoding, done: (error?: Error | null) => void): void {
        this.rest = { data: chunk, done };
        this.deliver();
    }

    private deliver(): void {
        while (this.rest && this.rest.data.length > 0 && this.unseen < WINDOW) {
            const piece = this.rest.data.subarray(0, Math.min(PIECE, WINDOW - this.unseen));
            this.rest.data = this.rest.data.subarray(piece.length);
            this.unseen += piece.length;
            this.link.tell('stream-data', { stream: this.id, data: piece.toString('base64') });
        }
        if (this.rest?.data.length !== 0) return;
        const { done } = this.rest;
        this.rest = undefined;
        done();
    }

    override _final(done: (error?: Error | null) => void): void {
        this.link.tell('stream-end', { stream: this.id });
        done();
    }

    override _read(): void {
        if (this.owed === 0) return;
        this.link.tell('stream-seen', { stream: this.id, amount: this.owed });
        this.owed = 0;
    }

    override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
        this.onGone();
        this.link.tell('stream-close', { stream: this.id });
        done(error);
    }

    /* From the other device */

    arrive(data: Buffer): void {
        this.owed += data.length;
        if (this.isEnded || this.owed > 2 * WINDOW) return void this.destroy();
        if (this.push(data)) this._read();
    }

    seen(amount: number): void {
        this.unseen = Math.max(0, this.unseen - Math.max(0, amount));
        this.deliver();
    }

    ended(): void {
        if (this.isEnded) return;
        this.isEnded = true;
        this.push(null);
    }

    /** What has already arrived is still read to its end. */
    left(): void {
        if (this.isEnded && !this.readableEnded) this.once('end', () => this.destroy());
        else this.destroy();
    }
}

/** Many connections over the one between two devices, each with its own limit. */
export class LinkStreams {
    private readonly streams = new Map<string, { link: Link; stream: LinkStream; isServed: boolean }>();
    private opening = 0;
    private readonly queue: (() => void)[] = [];

    /** `serve` is asked for every stream another device opens. It rejects what is not allowed. */
    constructor(devices: Devices, serve: (link: Link, wish: Fields, stream: Duplex) => Promise<void>) {
        const of = (link: Link, body: Fields) => this.streams.get(this.key(link, textOf(body.stream)))?.stream;
        devices.add({
            actions: {
                'stream-open': async (link, body) => {
                    const id = textOf(body.stream);
                    if (!/^[\w-]{1,80}$/.test(id) || this.streams.has(this.key(link, id)) || this.count(link) >= MOST_STREAMS) throw new Error('refused');
                    const stream = this.make(link, id, true);
                    try {
                        await serve(link, body, stream);
                    } catch (error) {
                        stream.destroy();
                        throw error;
                    }
                    return {};
                },
            },
            events: {
                'stream-data': (link, body) => of(link, body)?.arrive(Buffer.from(textOf(body.data), 'base64')),
                'stream-seen': (link, body) => of(link, body)?.seen(Number(body.amount) || 0),
                'stream-end': (link, body) => of(link, body)?.ended(),
                'stream-close': (link, body) => of(link, body)?.left(),
            },
            onUp: (link) => this.drop((other) => other.id === link.id && other !== link),
            onDown: (link) => this.drop((other) => other === link),
            onForget: (id) => this.drop((other) => other.id === id),
        });
    }

    private readonly key = (link: Link, id: string) => `${link.id} ${id}`;
    private readonly count = (link: Link) => [...this.streams.values()].filter((entry) => entry.link === link).length;

    private make(link: Link, id: string, isServed: boolean): LinkStream {
        const key = this.key(link, id);
        const stream = new LinkStream(link, id, () => this.streams.delete(key));
        this.streams.set(key, { link, stream, isServed });
        return stream;
    }

    async open(link: Link, wish: Fields): Promise<Duplex> {
        if (this.opening >= OPENED_AT_ONCE) await new Promise<void>((resolve) => this.queue.push(resolve));
        else this.opening++;
        const id = randomUUID();
        const stream = this.make(link, id, false);
        try {
            await link.ask('stream-open', { ...wish, stream: id }, OPEN_TAKES);
            return stream;
        } catch (error) {
            stream.destroy();
            throw error;
        } finally {
            const next = this.queue.shift();
            if (next) next();
            else this.opening--;
        }
    }

    /** Only what others have opened here. What this device has opened itself is up to the other one. */
    dropServed(isMeant: (link: Link) => boolean): void {
        for (const { link, stream, isServed } of [...this.streams.values()]) if (isServed && isMeant(link)) stream.destroy();
    }

    private drop(isMeant: (link: Link) => boolean): void {
        for (const { link, stream } of [...this.streams.values()]) if (isMeant(link)) stream.destroy();
    }
}
