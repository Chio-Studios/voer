import type { Health, Monitor, StatusPage } from '../../shared/widgets.ts';
import { readRemote, webAddress } from './remote.ts';
import { isFields, textOf } from '../lib/fields.ts';

const HEALTH: Record<number, Health> = { 0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance' };
const BEATS = 50;
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isFields) : []);

/** Page and readings of Uptime Kuma. */
export function readKuma(page: unknown, beats: unknown): StatusPage {
    const { config, incident, publicGroupList } = isFields(page) ? page : {};
    const { heartbeatList, uptimeList } = isFields(beats) ? beats : {};
    const monitors = list(publicGroupList).flatMap((group) => list(group.monitorList)).map((monitor): Monitor => {
        const id = String(monitor.id);
        const own = list(isFields(heartbeatList) ? heartbeatList[id] : undefined).slice(-BEATS).map((beat) => ({ health: HEALTH[Number(beat.status)] ?? 'pending', at: textOf(beat.time), ...(typeof beat.ping === 'number' ? { ping: beat.ping } : {}) }));
        const last = own.at(-1);
        const uptime = isFields(uptimeList) ? uptimeList[`${id}_24`] : undefined;
        return { name: textOf(monitor.name), health: last?.health ?? 'pending', beats: own, ...(last?.ping === undefined ? {} : { ping: last.ping }), ...(typeof uptime === 'number' ? { uptime } : {}) };
    });
    return { title: textOf(isFields(config) ? config.title : ''), incident: textOf(isFields(incident) ? incident.title : ''), monitors };
}

const pages = new Map<string, string>();
const histories = new Map<string, Monitor['beats']>();

/** The name under which Uptime Kuma keeps the page; a custom domain only reveals it in the HTML. */
async function kumaName(url: URL): Promise<string> {
    const known = pages.get(url.href);
    if (known !== undefined) return known;
    const fromPath = /^\/status\/([\w-]+)/.exec(url.pathname)?.[1];
    const name = fromPath ?? /\/api\/status-page\/([\w-]+)\/manifest\.json/.exec((await readRemote(url.href)).text)?.[1] ?? '';
    pages.set(url.href, name);
    return name;
}

/** An Uptime Kuma status page, otherwise only whether the address responds and how fast. */
export async function readStatus(address: string): Promise<StatusPage> {
    const url = webAddress(address);
    const name = await kumaName(url).catch(() => '');
    if (name) {
        const [page, beats] = await Promise.all([readRemote(`${url.origin}/api/status-page/${name}`), readRemote(`${url.origin}/api/status-page/heartbeat/${name}`)]);
        if (page.status === 200 && beats.status === 200) return readKuma(JSON.parse(page.text), JSON.parse(beats.text));
    }
    const startedAt = performance.now();
    const status = await readRemote(url.href).then((answer) => answer.status, () => 0);
    const beat = { health: status > 0 && status < 500 ? ('up' as const) : ('down' as const), ping: Math.round(performance.now() - startedAt), at: new Date().toISOString() };
    const beats = [...(histories.get(url.href) ?? []), beat].slice(-BEATS);
    histories.set(url.href, beats);
    return { title: url.host, incident: '', monitors: [{ name: url.host, ...beat, beats }] };
}
