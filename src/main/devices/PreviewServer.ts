import { connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { textOf } from '../lib/fields.ts';
import type { Devices } from './Devices.ts';
import type { Link } from './Link.ts';
import { LinkStreams } from './LinkStreams.ts';

const CONNECT_TAKES = 5000;

/** Lets another device reach the dev servers of a window. Every connection is checked, and only ports of that session exist for it. */
export class PreviewServer {
    readonly streams: LinkStreams;
    private readonly devices: Devices;

    constructor(devices: Devices, mayReach: (link: Link, window: string, port: number) => boolean) {
        this.devices = devices;
        this.streams = new LinkStreams(devices, async (link, wish, stream) => {
            const port = Number(wish.port);
            if (!Number.isInteger(port) || !mayReach(link, textOf(wish.window), port)) throw new Error('forbidden');
            await this.join(stream, port);
        });
    }

    private join(stream: Duplex, port: number): Promise<void> {
        return new Promise((resolve, reject) => {
            // Some servers only listen on ::1, so both are tried.
            const socket = connect({ host: 'localhost', port, allowHalfOpen: true, autoSelectFamily: true });
            const timer = setTimeout(() => socket.destroy(new Error('late')), CONNECT_TAKES);
            socket.once('connect', () => {
                clearTimeout(timer);
                resolve();
            });
            socket.on('error', reject);
            socket.on('close', () => {
                clearTimeout(timer);
                stream.destroy();
                // Given up while still connecting, otherwise the question would stay open forever.
                reject(new Error('closed'));
            });
            stream.on('close', () => socket.destroy());
            socket.pipe(stream).pipe(socket);
        });
    }

    /** A permission may have been taken away. */
    changed(): void {
        this.streams.dropServed((link) => !this.devices.mayOperate(link.id));
    }
}
