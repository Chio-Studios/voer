import { app, session, type Session } from 'electron';
import { areaOf } from '../../shared/preview-area.ts';
import type { Devices } from '../devices/Devices.ts';
import type { LinkStreams } from '../devices/LinkStreams.ts';
import { PreviewProxy } from '../devices/PreviewProxy.ts';

const HOST = '127.0.0.1';
const nameOf = (area: string) => area.slice(area.indexOf(':') + 1);

/** Previews of pages that run on another device. Each project there has its own sign-ins, apart from everything of this computer. */
export class RemotePreviews {
    private readonly devices: Devices;
    private readonly streams: LinkStreams;
    private readonly proxy = new PreviewProxy();
    private readonly names = new Map<Session, string>();

    constructor(devices: Devices, streams: LinkStreams) {
        this.devices = devices;
        this.streams = streams;
        app.on('login', (event, contents, _details, { isProxy, host, port }, answer) => {
            const name = isProxy && host === HOST && port === this.proxy.port && contents ? this.names.get(contents.session) : undefined;
            const password = name && this.proxy.passwordOf(name);
            if (!name || !password) return;
            event.preventDefault();
            answer(name, password);
        });
    }

    /** The area for the preview. Its way is set before the first page loads, otherwise `localhost` would be this computer. */
    async open(window: string, home: string): Promise<string> {
        const cut = window.indexOf('/');
        const [deviceId, id] = [window.slice(0, cut), window.slice(cut + 1)];
        const area = areaOf(`device ${deviceId} ${home}`);
        await this.proxy.start();
        const name = nameOf(area);
        this.proxy.allow(name, (port) => {
            const link = this.devices.link(deviceId);
            return link ? this.streams.open(link, { window: id, port }) : Promise.reject(new Error('away'));
        });
        const own = session.fromPartition(area);
        await own.setProxy({ mode: 'fixed_servers', proxyRules: `http://${HOST}:${this.proxy.port}`, proxyBypassRules: '<-loopback>' });
        this.names.set(own, name);
        return area;
    }

    stop(): void {
        this.proxy.stop();
    }
}
