import { lookup } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { DEVICE_PORT } from '../../shared/devices.ts';

export interface Place {
    host: string;
    port: number;
}

type Interfaces = ReturnType<typeof networkInterfaces>;

const PRIVATE = new BlockList();
for (const [network, prefix] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16]] as const) PRIVATE.addSubnet(network, prefix);

const isLoopback = (address: string) => address.startsWith('127.') && isIPv4(address);
const plain = (address: string) => address.replace(/^::ffff:/i, '');

/** Tunnels of a VPN have no hardware address, on macOS as well as on Windows. */
const NO_HARDWARE = '00:00:00:00:00:00';

const own = (interfaces: Interfaces) => Object.values(interfaces).flatMap((entries) => entries ?? []).filter((entry) => entry.family === 'IPv4' && !entry.internal && entry.mac !== NO_HARDWARE && PRIVATE.check(entry.address));

/** In the same network as this computer. A private address behind a router or a VPN tunnel does not count. */
export function isNear(remote: string, interfaces: Interfaces = networkInterfaces()): boolean {
    const address = plain(remote);
    if (!isIPv4(address)) return false;
    if (isLoopback(address)) return true;
    if (!PRIVATE.check(address)) return false;
    return own(interfaces).some(({ cidr }) => {
        const [network = '', prefix = '32'] = (cidr ?? '').split('/');
        if (!isIPv4(network)) return false;
        const near = new BlockList();
        near.addSubnet(network, Number(prefix));
        return near.check(address);
    });
}

export const ownAddresses = (interfaces: Interfaces = networkInterfaces()): string[] => own(interfaces).map((entry) => entry.address);

/** An address or a name such as `studio.local`, with `:port` if it is not the usual one. */
export function readPlace(text: string): Place | undefined {
    const match = /^([a-z\d](?:[a-z\d.-]{0,250}[a-z\d])?)(?::(\d{1,5}))?$/i.exec(text.trim());
    const port = Number(match?.[2] ?? DEVICE_PORT);
    if (!match?.[1] || port < 1 || port > 65_535) return undefined;
    // Digits and dots alone are an address, `1.2` would otherwise become `1.0.0.2`.
    if (/^[\d.]+$/.test(match[1]) && !isIPv4(match[1])) return undefined;
    return { host: match[1], port };
}

export const placeText = ({ host, port }: Place) => (port === DEVICE_PORT ? host : `${host}:${port}`);

/** Only an address in the local network, so that no name leads to the outside. */
export async function nearAddress(host: string): Promise<string | undefined> {
    const found = isIPv4(host) ? [{ address: host }] : await lookup(host, { family: 4, all: true }).catch(() => []);
    return found.find(({ address }) => isNear(address))?.address;
}
