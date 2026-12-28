import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { TLSSocket } from 'node:tls';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Link } from '../src/main/devices/Link.ts';
import { claude, moment, pairedSides, root, side, until, usePorts, type Side } from './device-sides.ts';

usePorts(48_150);

/* Nobody pulls the cable by hand for this, so the tests do: the line breaks hard, or it goes silent without a word, as with sleep and lost Wi-Fi. */

const socketOf = (link: Link) => (link as unknown as { channel: { socket: TLSSocket } }).channel.socket;
const linkOf = ({ devices }: Side) => devices.connected()[0] as Link;

/** From now on nothing arrives any more in either direction, and neither side is told. */
function silence(...sides: Side[]): void {
    for (const entry of sides) {
        const socket = socketOf(linkOf(entry));
        socket.removeAllListeners('data');
        socket.resume();
        socket.write = () => true;
    }
}
const cut = (entry: Side) => socketOf(linkOf(entry)).destroy();
const BREAKS: [name: string, how: (mac: Side, pc: Side) => void][] = [
    ['cut', (mac) => cut(mac)],
    ['cut over there', (_mac, pc) => cut(pc)],
    ['silent', (mac, pc) => silence(mac, pc)],
];

async function operated() {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    await settled(mac, pc);
    pc.devices.allowOperating(macId, true);
    const id = `${pcId}/w/claude`;
    await mac.remote.open(id, 80, 24);
    await until(() => mac.screen.resets > 0, 'open');
    return { mac, pc, macId, pcId, id };
}
/** Both use the same line, and that for a moment: right after connecting two calls can cross, and one of them is given up. */
async function settled(mac: Side, pc: Side): Promise<void> {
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
async function backAfter(mac: Side, pc: Side, before: Link): Promise<void> {
    await until(() => mac.devices.connected().length === 1 && linkOf(mac) !== before, 'connected again');
    await settled(mac, pc);
}

for (const [name, breakIt] of BREAKS) {
    test(`In the middle of output, ${name}: afterwards the screen is complete, without a gap and without anything twice`, async () => {
        const { mac, pc } = await operated();
        let [line, all] = [0, ''];
        const print = () => {
            const text = `line ${++line}\r\n`;
            all += text;
            pc.terminals.print('w', text);
        };
        const timer = setInterval(print, 2);
        await until(() => mac.screen.text.includes('line 20\r'), 'output');
        const [before, resets] = [linkOf(mac), mac.screen.resets];
        breakIt(mac, pc);
        await backAfter(mac, pc, before);
        await until(() => mac.screen.resets > resets, 'drawn again');
        await moment(40);
        clearInterval(timer);
        await until(() => mac.screen.text === all, `the same text, ${mac.screen.text.length} of ${all.length}`);
    });

    test(`While typing, ${name}: no key arrives twice, late or in another order, and afterwards typing works again`, async () => {
        const { mac, pc, id } = await operated();
        let count = 0;
        const timer = setInterval(() => mac.remote.write(id, `${++count},`), 2);
        await until(() => pc.terminals.written.length > 20, 'keys');
        const [before, resets] = [linkOf(mac), mac.screen.resets];
        breakIt(mac, pc);
        await backAfter(mac, pc, before);
        await until(() => mac.screen.resets > resets, 'drawn again');
        const [sent, arrived] = [count, pc.terminals.written.length];
        await until(() => pc.terminals.written.length > arrived + 10, 'keys again');
        clearInterval(timer);
        const keys = pc.terminals.written.map((entry) => Number(entry.slice('w: '.length, -1)));
        assert.deepEqual(keys, [...new Set(keys)].sort((a, b) => a - b));
        assert.ok(keys.includes(sent + 5));
        assert.equal(pc.terminals.sizeOf('w')?.cols, 80);
    });

    test(`While a file goes across, ${name}: it is said at once, nothing half stays, and the next attempt works`, async () => {
        const { mac, pc, id } = await operated();
        const data = new Uint8Array(6_000_000).fill(7);
        const inbox = join(root, `inbox-${pc.number}`);
        const sending = mac.remote.sendFile(id, 'large.bin', data);
        const outcome = sending.then(() => 'arrived', () => 'failed');
        await until(() => existsSync(inbox) && readdirSync(inbox).length === 1, 'begun');
        const [before, since] = [linkOf(mac), Date.now()];
        breakIt(mac, pc);
        assert.equal(await outcome, 'failed');
        assert.ok(Date.now() - since < 2000);
        await backAfter(mac, pc, before);
        await until(() => readdirSync(inbox).length === 0, 'half a file is gone');
        const { path } = await mac.remote.sendFile(id, 'large.bin', data);
        assert.equal(readFileSync(path).length, data.length);
    });
}

test('The new line is there before the end of the old one is noticed: half a file does not take up a place for good', async () => {
    const { mac, pc, id } = await operated();
    const inbox = join(root, `inbox-${pc.number}`);
    for (let round = 0; round < 5; round++) {
        const sending = mac.remote.sendFile(id, 'large.bin', new Uint8Array(6_000_000)).then(() => 'arrived', () => 'failed');
        await until(() => existsSync(inbox) && readdirSync(inbox).length > 0, 'begun');
        // Only this side gives up, the other one still believes in the old line.
        const [before, there] = [linkOf(mac), socketOf(linkOf(pc))];
        there.removeAllListeners('end').removeAllListeners('close').removeAllListeners('error').on('error', () => undefined);
        cut(mac);
        assert.equal(await sending, 'failed');
        await backAfter(mac, pc, before);
    }
    await until(() => readdirSync(inbox).length === 0, 'half files are gone');
    assert.ok((await mac.remote.sendFile(id, 'small.bin', new Uint8Array(9))).path);
});

test('Waking up after a line that died in sleep: asked at once, connected and drawn again, without waiting for the silence', async () => {
    const { mac, pc } = await operated();
    const before = linkOf(mac);
    silence(mac, pc);
    pc.terminals.print('w', 'while asleep');
    mac.devices.wake();
    pc.devices.wake();
    await backAfter(mac, pc, before);
    await until(() => mac.screen.text.endsWith('while asleep'), 'drawn again');
});

test('Back under another address: the open window goes on by itself', async () => {
    const { mac, pc } = await operated();
    pc.terminals.print('w', 'before ');
    await until(() => mac.screen.text === 'before ', 'before');
    await pc.devices.stop();
    await until(() => mac.devices.connected().length === 0, 'away');
    // Whoever has moved still finds the other one, and that one learns the new place from it.
    pc.store.port += 40;
    pc.terminals.print('w', 'after');
    await pc.devices.start();
    await until(() => mac.screen.text === 'before after', 'drawn again');
    assert.equal(mac.devices.state().devices[0]?.address, `127.0.0.1:${pc.store.port}`);
});

test('Many breaks in a row: one connection, one viewer, one screen', async () => {
    const { mac, pc } = await operated();
    for (let round = 0; round < 8; round++) {
        const before = linkOf(mac);
        BREAKS[round % 2]?.[1](mac, pc);
        await backAfter(mac, pc, before);
        pc.terminals.print('w', `${round} `);
    }
    await until(() => mac.screen.text === '0 1 2 3 4 5 6 7 ', 'everything');
    assert.equal(pc.seen.operators.length, 1);
    assert.equal(pc.seen.visits.length, 1);
});

test('The permission goes while the line is down: it does not come back with the line', async () => {
    const { mac, pc, macId, id } = await operated();
    const before = linkOf(mac);
    cut(mac);
    pc.devices.allowOperating(macId, false);
    pc.terminals.print('w', 'secret');
    await backAfter(mac, pc, before);
    mac.remote.write(id, 'x');
    await moment(80);
    assert.doesNotMatch(mac.screen.text, /secret/);
    assert.deepEqual([pc.terminals.written, pc.seen.operators.length], [[], 0]);
});
