import type { TLSSocket } from 'node:tls';
import type { Link } from '../src/main/devices/Link.ts';
import { moment, until, type Side } from './device-sides.ts';

export const socketOf = (link: Link) => (link as unknown as { channel: { socket: TLSSocket } }).channel.socket;
export const linkOf = ({ devices }: Side) => devices.connected()[0] as Link;

/** From now on nothing arrives any more in either direction, and neither side is told. */
export function silence(...sides: Side[]): void {
    for (const entry of sides) {
        const socket = socketOf(linkOf(entry));
        socket.removeAllListeners('data');
        socket.resume();
        socket.write = () => true;
    }
}
export const cut = (entry: Side) => socketOf(linkOf(entry)).destroy();
/** Both use the same line, and that for a moment: right after connecting two calls can cross, and one of them is given up. */
export async function settled(mac: Side, pc: Side): Promise<void> {
    const isSame = () => {
        const [one, two] = [mac.devices.connected()[0], pc.devices.connected()[0]];
        return one !== undefined && two !== undefined && socketOf(one).localPort === socketOf(two).remotePort && socketOf(one).remotePort === socketOf(two).localPort;
    };
    for (let calm = 0; calm < 6; calm++) {
        await moment(15);
        if (!isSame()) {
            calm = -1;
            await until(isSame, 'both on the same line');
        }
    }
}
export async function backAfter(mac: Side, pc: Side, before: Link): Promise<void> {
    await until(() => mac.devices.connected().length === 1 && linkOf(mac) !== before, 'connected again');
    await settled(mac, pc);
}
