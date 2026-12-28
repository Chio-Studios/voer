import { app, session } from 'electron';
import { areaOf } from '../../shared/preview-area.ts';
import type { Devices } from '../devices/Devices.ts';
import type { LinkStreams } from '../devices/LinkStreams.ts';
import { PreviewProxy } from '../devices/PreviewProxy.ts';

const HOST = '127.0.0.1';
/** Every proxy only knows this one, the password makes the difference. */
const NAME = 'preview';

/** Previews of pages that run on another device. Each project there has its own sign-ins, apart from everything of this computer. */
export class RemotePreviews {
    private readonly devices: Devices;
    private readonly streams: LinkStreams;
    /** One per area. A service worker asks without a page, then only the port says which preview it belongs to. */
    private readonly proxies = new Map<string, PreviewProxy>();

    constructor(devices: Devices, streams: LinkStreams) {
        this.devices = devices;
        this.streams = streams;
        app.on('login', (event, _contents, _details, { isProxy, host, port }, answer) => {
            const proxy = isProxy && host === HOST ? [...this.proxies.values()].find((entry) => entry.port === port) : undefined;
            const password = proxy?.passwordOf(NAME);
            if (!password) return;
            event.preventDefault();
            answer(NAME, password);
        });
    }

    /** The area for the preview. Its way is set before the first page loads, otherwise `localhost` would be this computer. */
    async open(window: string, home: string): Promise<string> {
        const cut = window.indexOf('/');
        const [deviceId, id] = [window.slice(0, cut), window.slice(cut + 1)];
        const area = areaOf(`device ${deviceId} ${home}`);
        const proxy = this.proxies.get(area) ?? new PreviewProxy();
        this.proxies.set(area, proxy);
        await proxy.start();
        proxy.allow(NAME, window, (port) => {
            const link = this.devices.link(deviceId);
            return link ? this.streams.open(link, { window: id, port }) : Promise.reject(new Error('away'));
        });
        await session.fromPartition(area).setProxy({ mode: 'fixed_servers', proxyRules: `http://${HOST}:${proxy.port}`, proxyBypassRules: '<-loopback>' });
        return area;
    }

    stop(): void {
        for (const proxy of this.proxies.values()) proxy.stop();
    }
}
