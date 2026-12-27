import type { TLSSocket } from 'node:tls';
import { isFields, type Fields } from '../lib/fields.ts';

const HEAD = 4;
/** Whoever does not read what is sent must not fill up the memory. */
const MOST_UNSENT = 8_000_000;
const LAST_WORDS_TAKE = 1000;

/** Cuts the stream into messages. The length is checked before anything is kept. */
export class FrameReader {
    private readonly limit: number;
    private parts: Buffer[] = [];
    private size = 0;

    constructor(limit: number) {
        this.limit = limit;
    }

    read(data: Buffer): Fields[] {
        this.parts.push(data);
        this.size += data.length;
        const found: Fields[] = [];
        for (let body = this.next(); body; body = this.next()) {
            const message: unknown = JSON.parse(body.toString('utf8'));
            if (!isFields(message)) throw new Error('not a message');
            found.push(message);
        }
        return found;
    }

    private next(): Buffer | undefined {
        if (this.size < HEAD) return undefined;
        if ((this.parts[0]?.length ?? 0) < HEAD) this.join();
        const length = this.parts[0]?.readUInt32BE(0) ?? 0;
        if (length === 0 || length > this.limit) throw new Error('too large');
        if (this.size < HEAD + length) return undefined;
        const all = this.join();
        const rest = all.subarray(HEAD + length);
        this.parts = rest.length > 0 ? [rest] : [];
        this.size = rest.length;
        return all.subarray(HEAD, HEAD + length);
    }

    private join(): Buffer {
        const all = this.parts.length === 1 && this.parts[0] ? this.parts[0] : Buffer.concat(this.parts);
        this.parts = [all];
        return all;
    }
}

export function frame(message: Fields): Buffer {
    const body = Buffer.from(JSON.stringify(message));
    const head = Buffer.alloc(HEAD);
    head.writeUInt32BE(body.length);
    return Buffer.concat([head, body]);
}

interface ChannelListeners {
    onMessage: (message: Fields) => void;
    onClose: () => void;
}

/** Numbered messages over an encrypted connection. Anything unexpected ends it, there is no answer to that. */
export class Channel {
    isOpen = true;
    private readonly socket: TLSSocket;
    private readonly limit: number;
    private readonly listeners: ChannelListeners;
    private sent = 0;
    private received = 0;

    constructor(socket: TLSSocket, limit: number, listeners: ChannelListeners) {
        this.socket = socket;
        this.limit = limit;
        this.listeners = listeners;
        const reader = new FrameReader(limit);
        socket.on('data', (data: Buffer) => {
            try {
                for (const message of reader.read(data)) this.take(message);
            } catch {
                this.close();
            }
        });
        socket.on('error', () => this.close());
        socket.on('close', () => this.close());
        socket.on('end', () => this.close());
        // It may have been closed while the handshake was still being looked at.
        if (socket.destroyed) queueMicrotask(() => this.close());
    }

    private take(message: Fields): void {
        if (!this.isOpen) return;
        if (message.n !== this.received + 1) return this.close();
        this.received++;
        this.listeners.onMessage(message);
    }

    /** `false` if it is too large or nobody is there any more. */
    send(message: Fields): boolean {
        if (!this.isOpen) return false;
        const data = frame({ ...message, n: this.sent + 1 });
        if (data.length - HEAD > this.limit) return false;
        if (this.socket.writableLength > MOST_UNSENT) {
            this.close();
            return false;
        }
        this.sent++;
        this.socket.write(data);
        return true;
    }

    /** `last` still goes out, everything that arrives after it is ignored. */
    close(last?: Fields): void {
        if (!this.isOpen) return;
        const isSent = last !== undefined && this.send(last);
        // Sending may already have closed it.
        if (!this.isOpen) return;
        this.isOpen = false;
        if (isSent) {
            this.socket.end();
            setTimeout(() => this.socket.destroy(), LAST_WORDS_TAKE).unref();
        } else this.socket.destroy();
        this.listeners.onClose();
    }
}
