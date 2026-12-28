import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect as connectPlain } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import type { TLSSocket } from 'node:tls';
import { connect as connectTls } from 'node:tls';
import { createIdentity, deviceId } from '../src/main/devices/certificate.ts';
import { frame, FrameReader } from '../src/main/devices/Channel.ts';
import { DEVICE_TIMES, Devices, type DeviceTimes } from '../src/main/devices/Devices.ts';
import { cleanName, DeviceStore, readIntroduction, type DeviceVault } from '../src/main/devices/DeviceStore.ts';
import { LINK_LIMIT } from '../src/main/devices/Link.ts';
import { dial, Listener, ownId } from '../src/main/devices/Listener.ts';
import { isNear, readPlace } from '../src/main/devices/local-net.ts';
import { commitment, pair, PAIRING_LIMIT, pairingCode } from '../src/main/devices/pairing.ts';
import { DEVICE_PORT, type DevicesState } from '../src/shared/devices.ts';
import type { Fields } from '../src/main/lib/fields.ts';

const HOST = '127.0.0.1';
const QUICK: DeviceTimes = { beat: 40, silence: 800, hello: 150, retry: [20, 40, 80], window: 3000, pairingStep: 400, praise: 1000 };
/** Turned around, so that a test sees whether it was used. */
const vault: DeviceVault = { seal: async (text) => [...text].reverse().join(''), open: async (text) => [...text].reverse().join('') };

const root = mkdtempSync(join(tmpdir(), 'voer-devices-'));
const running: Devices[] = [];
const closing: (() => void)[] = [];
afterEach(async () => {
    for (const close of closing.splice(0)) close();
    await Promise.all(running.splice(0).map((devices) => devices.stop()));
});
after(() => rmSync(root, { recursive: true, force: true }));

let count = 0;
function device(name: string, { folder = join(root, `${name}-${count + 1}`), times = QUICK } = {}) {
    count++;
    const store = new DeviceStore(folder, vault);
    store.name = name;
    // Away from the ports of a real app, on this address the tests would take its calls.
    if (store.port === DEVICE_PORT) store.port = 47_800 + count;
    const states: DevicesState[] = [];
    const devices = new Devices({ store, times, host: HOST, onChange: (state) => states.push(state) });
    running.push(devices);
    return { devices, store, folder, states, state: () => devices.state(), port: () => store.port, address: () => `${HOST}:${store.port}` };
}
type Side = ReturnType<typeof device>;

async function until(isTrue: () => boolean, what: string, takes = 4000): Promise<void> {
    for (const end = Date.now() + takes; !isTrue(); await new Promise((done) => setTimeout(done, 5))) if (Date.now() > end) assert.fail(`did not happen: ${what}`);
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const codeOf = ({ state }: Side) => {
    const { pairing } = state();
    return pairing && 'code' in pairing ? pairing.code : '';
};
const isConnected = ({ state }: Side) => state().devices[0]?.state === 'connected';

async function paired(first = device('First'), second = device('Second')) {
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    first.devices.openPairing();
    void second.devices.pairWith(first.address());
    await until(() => codeOf(first) !== '' && codeOf(second) !== '', 'both show a code');
    const codes = [codeOf(first), codeOf(second)];
    first.devices.confirmPairing(codeOf(first));
    second.devices.confirmPairing(codeOf(second));
    await until(() => isConnected(first) && isConnected(second), 'connected');
    return { first, second, codes };
}

/** Connects as a device with a key of its own and collects what comes back. */
async function stranger(port: number, identity = createIdentity()) {
    const { socket, id } = await dial(identity, HOST, port);
    closing.push(() => socket.destroy());
    const heard: Buffer[] = [];
    let isClosed = false;
    socket.on('data', (data: Buffer) => heard.push(data));
    socket.on('close', () => (isClosed = true));
    return { socket, id, own: ownId(identity), heard, isClosed: () => isClosed };
}

test('Certificate: valid, signed by its own key, and says nothing about the device', () => {
    const { certificate, key } = createIdentity();
    const read = new X509Certificate(certificate);
    assert.equal(read.verify(read.publicKey), true);
    assert.equal(read.subject, 'CN=device');
    assert.match(key, /PRIVATE KEY/);
    assert.match(deviceId(read), /^[0-9a-f]{64}$/);
    assert.notEqual(deviceId(read), ownId(createIdentity()));
});

test('Local network: only addresses in the same network count', () => {
    const interfaces = {
        en0: [{ address: '10.20.30.4', cidr: '10.20.30.4/24', netmask: '255.255.255.0', family: 'IPv4' as const, mac: '02:00:00:00:00:01', internal: false }],
        utun4: [{ address: '10.8.0.2', cidr: '10.8.0.2/16', netmask: '255.255.0.0', family: 'IPv4' as const, mac: '00:00:00:00:00:00', internal: false }],
        utun0: [{ address: '100.70.1.1', cidr: '100.70.1.1/10', netmask: '255.192.0.0', family: 'IPv4' as const, mac: '', internal: false }],
    };
    for (const address of ['10.20.30.99', '::ffff:10.20.30.99', '127.0.0.1']) assert.equal(isNear(address, interfaces), true, address);
    for (const address of ['10.20.31.99', '10.8.0.77', '172.16.0.1', '8.8.8.8', '100.70.1.2', '::1', 'fe80::1', '', 'example.com']) assert.equal(isNear(address, interfaces), false, address);
});

test('Address: with and without port, nothing else', () => {
    assert.deepEqual(readPlace(' 10.20.30.4 '), { host: '10.20.30.4', port: 47_610 });
    assert.deepEqual(readPlace('studio.local:5000'), { host: 'studio.local', port: 5000 });
    for (const text of ['', '1.2', '999.1.1.1', 'http://studio.local', 'a b', 'studio.local:0', 'studio.local:70000', '-x', 'user@host', 'a/b']) assert.equal(readPlace(text), undefined, text);
});

test('Messages: cut correctly wherever the stream is split', () => {
    const messages = [{ a: 1 }, { text: 'ö'.repeat(300) }, { b: [] }];
    const stream = Buffer.concat(messages.map(frame));
    for (const size of [1, 3, 7, 64, stream.length]) {
        const reader = new FrameReader(4096);
        const found: Fields[] = [];
        for (let at = 0; at < stream.length; at += size) found.push(...reader.read(stream.subarray(at, at + size)));
        assert.deepEqual(found, messages);
    }
});

test('Messages: too large is refused by the length alone, and only objects count', () => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(4097);
    assert.throws(() => new FrameReader(4096).read(head));
    assert.throws(() => new FrameReader(4096).read(Buffer.alloc(4)));
    for (const text of ['[1]', '"x"', 'null', '{']) {
        const body = Buffer.from(text);
        const length = Buffer.alloc(4);
        length.writeUInt32BE(body.length);
        assert.throws(() => new FrameReader(4096).read(Buffer.concat([length, body])), text);
    }
});

test('Name from another device: no control characters, nothing that turns the text around', () => {
    assert.equal(cleanName('\u202eevil\x1b[31m\n Mac ', 'mac'), 'evil[31m Mac');
    assert.equal(cleanName('x'.repeat(500), 'mac').length, 40);
    assert.equal(cleanName({}, 'windows'), 'Windows PC');
    assert.equal(readIntroduction({ name: 'x', system: 'amiga', port: 1 }), undefined);
    assert.equal(readIntroduction({ name: 'x', system: 'mac', port: '1' }), undefined);
});

test('Pairing code: depends on every part and always has six digits', () => {
    const parts = ['a', 'b', 'c', 'd'] as const;
    const code = pairingCode(...parts);
    assert.match(code, /^\d{6}$/);
    for (let index = 0; index < 4; index++) assert.notEqual(pairingCode(...(parts.map((part, at) => (at === index ? 'x' : part)) as [string, string, string, string])), code);
    for (let round = 0; round < 200; round++) assert.match(pairingCode('a', 'b', 'c', String(round)), /^\d{6}$/);
});

test('Off: no port is open', async () => {
    const side = device('Off');
    await side.devices.start();
    assert.deepEqual(side.state().addresses, []);
    await side.devices.switch(true);
    const port = side.port();
    await side.devices.switch(false);
    const error = await new Promise<NodeJS.ErrnoException>((done) => connectPlain(port, HOST).on('error', done).on('connect', () => done(new Error('open'))));
    assert.equal(error.code, 'ECONNREFUSED');
});

test('Switching quickly ends in the last state', async () => {
    const side = device('Quick');
    void side.devices.switch(true);
    void side.devices.switch(false);
    void side.devices.switch(true);
    await side.devices.switch(false);
    await assert.rejects(dial(createIdentity(), HOST, side.port()));
});

test('Pairing: same code on both, connected afterwards, both know the name', async () => {
    const { first, second, codes } = await paired();
    assert.equal(codes[0], codes[1]);
    assert.match(codes[0] ?? '', /^\d{6}$/);
    assert.equal(first.state().devices[0]?.name, 'Second');
    assert.equal(second.state().devices[0]?.name, 'First');
    assert.equal(first.state().pairingEnd, 'paired');
});

test('Both directions: ask, answer and messages, no matter who has called', async () => {
    const { first, second } = await paired();
    for (const side of [first, second]) {
        const result = await side.devices.test(side.state().devices[0]?.id ?? '');
        assert.equal(result.events, result.expected);
        assert.ok(result.thereMs > 0 && result.backMs > 0);
    }
    first.devices.rename('Studio');
    await until(() => second.state().devices[0]?.name === 'Studio', 'new name');
    second.devices.rename('Desk');
    await until(() => first.state().devices[0]?.name === 'Desk', 'new name back');
});

test('Both call each other at the same moment: what is asked or renamed meanwhile still arrives', async (context) => {
    context.mock.method(Math, 'random', () => 0);
    for (let round = 0; round < 12; round++) {
        const { first, second } = await paired();
        const results = await Promise.all([first, second].map(({ devices, state }) => devices.test(state().devices[0]?.id ?? '')));
        for (const { events, expected } of results) assert.equal(events, expected);
        first.devices.rename('Studio');
        await until(() => second.state().devices[0]?.name === 'Studio', 'new name');
        await Promise.all([first.devices.stop(), second.devices.stop()]);
    }
});

test('Pairing: nothing is kept until both have confirmed', async () => {
    const [first, second] = [device('First'), device('Second')];
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    first.devices.openPairing();
    void second.devices.pairWith(first.address());
    await until(() => codeOf(first) !== '' && codeOf(second) !== '', 'code');
    second.devices.confirmPairing(codeOf(second));
    await pause(60);
    assert.equal(second.state().pairing?.phase, 'waiting');
    assert.equal(first.store.devices.length + second.store.devices.length, 0);
    first.devices.cancelPairing();
    await until(() => second.state().pairing === null, 'cancelled there too');
    assert.equal(second.state().pairingEnd, 'cancelled');
    assert.equal(first.store.devices.length + second.store.devices.length, 0);
});

test('Pairing: runs out if nobody confirms', async () => {
    const times = { ...QUICK, window: 200 };
    const [first, second] = [device('First', { times }), device('Second', { times })];
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    first.devices.openPairing();
    void second.devices.pairWith(first.address());
    await until(() => codeOf(first) !== '', 'code');
    second.devices.confirmPairing(codeOf(second));
    await until(() => first.state().pairing === null && second.state().pairing === null, 'over');
    assert.equal(first.store.devices.length + second.store.devices.length, 0);
});

test('Pairing: not without the click over there', async () => {
    const [first, second] = [device('First'), device('Second')];
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    await second.devices.pairWith(first.address());
    await until(() => second.state().pairingEnd === 'refused', 'refused');
    assert.equal(first.state().pairing, null);
    await second.devices.pairWith(second.address());
    assert.equal(second.state().pairingEnd, 'self');
    await assert.rejects(second.devices.pairWith('not an address'));
});

test('Pairing: one attempt per click, a second device is turned away', async () => {
    const first = device('First');
    await first.devices.switch(true);
    first.devices.openPairing();
    const one = await stranger(first.port());
    await until(() => one.heard.length > 0, 'commitment');
    const two = await stranger(first.port());
    await until(two.isClosed, 'turned away');
    assert.equal(two.heard.length, 0);
    one.socket.write(frame({ n: 1, step: 'nonce', value: 'a'.repeat(64) }));
    await until(() => codeOf(first) !== '', 'code');
    one.socket.destroy();
    await until(() => first.state().pairing === null, 'over');
    const three = await stranger(first.port());
    await until(three.isClosed, 'closed again');
    assert.equal(three.heard.length, 0);
});

test('Pairing: someone in between leads to different codes', async () => {
    const [first, second] = [device('First'), device('Second')];
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    const between = createIdentity();
    const listener = new Listener(between, (socket, id) => void relay(socket, id));
    closing.push(() => listener.close());
    await listener.open(47_700, HOST);
    const introduction = () => ({ name: 'First', system: 'mac' as const, port: 1 });
    const common = { own: ownId(between), introduction, readIntroduction, ask: async () => true, stepTakes: 400, personTakes: 400 };
    async function relay(socket: TLSSocket, id: string) {
        const { socket: onward, id: target } = await dial(between, HOST, first.port());
        void pair({ ...common, socket, isDialer: false, other: id }).catch(() => undefined);
        void pair({ ...common, socket: onward, isDialer: true, other: target }).catch(() => undefined);
    }
    first.devices.openPairing();
    void second.devices.pairWith(`${HOST}:${listener.port}`);
    await until(() => codeOf(first) !== '' && codeOf(second) !== '', 'codes');
    assert.notEqual(codeOf(first), codeOf(second));
});

test('Pairing: a random number that does not match its commitment is refused', async () => {
    const second = device('Second');
    await second.devices.switch(true);
    const cheat = createIdentity();
    const listener = new Listener(cheat, (socket, id) => {
        socket.write(frame({ n: 1, step: 'commit', value: commitment(ownId(cheat), id, 'a'.repeat(64)) }));
        socket.write(frame({ n: 2, step: 'reveal', value: 'b'.repeat(64) }));
    });
    closing.push(() => listener.close());
    await listener.open(47_701, HOST);
    await second.devices.pairWith(`${HOST}:${listener.port}`);
    await until(() => second.state().pairing === null, 'over');
    assert.equal(second.state().pairingEnd, 'refused');
    assert.equal(second.store.devices.length, 0);
});

test('Unknown device: closed without a word, also with a paired name or without a key', async () => {
    const { first } = await paired();
    const unknown = await stranger(first.port());
    unknown.socket.write(frame({ n: 1, kind: 'hello', protocol: 1, name: 'Second', system: 'mac', port: 1 }));
    await until(unknown.isClosed, 'closed');
    assert.equal(unknown.heard.length, 0);
    const heard: Buffer[] = [];
    const bare = connectTls({ host: HOST, port: first.port(), rejectUnauthorized: false, minVersion: 'TLSv1.3' });
    bare.on('data', (data: Buffer) => heard.push(data)).on('error', () => undefined);
    await new Promise((done) => bare.on('close', done));
    assert.equal(heard.length, 0);
    assert.equal(isConnected(first), true);
});

test('Unknown connections: at most eight at a time, and none stays forever', async () => {
    const first = device('First');
    await first.devices.switch(true);
    const silent = Array.from({ length: 12 }, () => connectPlain(first.port(), HOST));
    let closed = 0;
    for (const socket of silent) {
        socket.on('error', () => undefined).on('close', () => closed++);
        closing.push(() => socket.destroy());
    }
    await until(() => closed === 4, 'the last four are turned away');
    await until(() => closed === 12, 'the others do not stay', 7000);
    await assert.rejects(new Promise((_done, fail) => connectTls({ host: HOST, port: first.port(), rejectUnauthorized: false, maxVersion: 'TLSv1.2' }).on('error', fail)));
});

/** A paired device whose messages the test writes itself. */
async function handmade() {
    const first = device('First');
    await first.devices.switch(true);
    const identity = createIdentity();
    first.store.put({ id: ownId(identity), name: 'Handmade', system: 'mac', port: 1, address: '', lastSeenAt: 0 });
    const line = await stranger(first.port(), identity);
    const reader = new FrameReader(LINK_LIMIT);
    let read = 0;
    const answers: Fields[] = [];
    const messages = () => {
        while (read < line.heard.length) answers.push(...reader.read(line.heard[read++] ?? Buffer.alloc(0)));
        return answers;
    };
    let n = 0;
    const say = (message: Fields) => {
        const data = frame({ ...message, n: ++n });
        line.socket.write(data);
        return data;
    };
    say({ kind: 'hello', protocol: 1, name: 'Handmade', system: 'mac', port: 1 });
    await until(() => isConnected(first), 'connected');
    return { ...line, first, say, messages };
}

test('Old messages: a repeated one ends the connection', async () => {
    const { first, say, socket, messages, isClosed } = await handmade();
    const data = say({ kind: 'ask', id: 1, name: 'echo', body: {} });
    await until(() => messages().some((message) => message.kind === 'answer'), 'answer');
    socket.write(data);
    await until(isClosed, 'closed');
    assert.equal(messages().filter((message) => message.kind === 'answer').length, 1);
    assert.equal(isConnected(first), false);
});

test('Messages that are too large end the connection', async () => {
    const { first, socket, isClosed } = await handmade();
    const head = Buffer.alloc(4);
    head.writeUInt32BE(LINK_LIMIT + 1);
    socket.write(head);
    await until(isClosed, 'closed');
    assert.equal(isConnected(first), false);
    assert.ok(PAIRING_LIMIT < LINK_LIMIT);
});

test('Only the fixed actions exist, whatever is asked for', async () => {
    const { say, messages } = await handmade();
    const names = ['run', 'constructor', '__proto__', 'toString', '', 'saveSettings'];
    names.forEach((name, index) => say({ kind: 'ask', id: index + 1, name, body: { command: 'ls' } }));
    await until(() => messages().filter((message) => message.kind === 'answer').length === names.length, 'answers');
    for (const message of messages().filter((entry) => entry.kind === 'answer')) assert.deepEqual([message.isGood, message.error], [false, 'unknown']);
});

test('Silence: a device that no longer answers counts as gone', async () => {
    const { first, isClosed } = await handmade();
    await until(isClosed, 'closed');
    const [entry] = first.state().devices;
    assert.equal(entry?.state, 'away');
    assert.equal(entry?.name, 'Handmade');
    assert.ok((entry?.lastSeenAt ?? 0) > 0);
});

test('Another protocol: named as such, and nothing is answered', async () => {
    const first = device('First');
    await first.devices.switch(true);
    const identity = createIdentity();
    first.store.put({ id: ownId(identity), name: 'Newer', system: 'mac', port: 1, address: '', lastSeenAt: 0 });
    const line = await stranger(first.port(), identity);
    line.socket.write(frame({ n: 1, kind: 'hello', protocol: 2 }));
    await until(() => first.state().devices[0]?.state === 'differs', 'differs');
});

test('Restart: connects again by itself with the same key', async () => {
    const { first, second } = await paired();
    await first.devices.stop();
    await until(() => !isConnected(second), 'gone');
    const again = device('First', { folder: first.folder });
    await again.devices.start();
    await until(() => isConnected(again) && isConnected(second), 'back');
    assert.doesNotMatch(readFileSync(join(first.folder, 'devices/key.json'), 'utf8'), /BEGIN PRIVATE KEY/);
});

test('New port: one side finds the other, and that is enough for both', async () => {
    const { first, second } = await paired();
    await first.devices.stop();
    await until(() => !isConnected(second), 'gone');
    const again = device('First', { folder: first.folder });
    again.store.port = 47_750;
    await again.devices.start();
    await until(() => isConnected(second), 'back');
    assert.equal(second.store.devices[0]?.port, 47_750);
});

test('New address that only one side can learn: entering it is enough, without a new code', async () => {
    const { first, second } = await paired();
    await first.devices.stop();
    await until(() => !isConnected(second), 'gone');
    const again = device('First', { folder: first.folder });
    again.store.port = 47_790;
    // As on a Mac that is not allowed to call other devices.
    again.store.devices = again.store.devices.map((entry) => ({ ...entry, address: '', typed: undefined }) as unknown as typeof entry);
    await again.devices.start();
    await pause(150);
    assert.equal(isConnected(second), false);
    await second.devices.pairWith(again.address());
    await until(() => isConnected(second) && isConnected(again), 'connected');
    assert.equal(second.state().pairingEnd, 'found');
    assert.equal(second.store.devices[0]?.port, 47_790);
});

test('Last seen: the last sign of life, and a success does not stay forever', async () => {
    const { first, second } = await paired();
    await until(() => first.state().pairingEnd === null, 'gone after a while');
    const link = (first.devices as unknown as { links: Map<string, { heardAt: number; close: () => void }> }).links.values().next().value;
    assert.ok(link);
    link.heardAt = 1000;
    link.close();
    assert.equal(first.store.devices[0]?.lastSeenAt, 1000);
    await until(() => isConnected(first) && isConnected(second), 'back');
});

test('After sleep: both call at once and one connection stays', async () => {
    const { first, second } = await paired();
    for (let round = 0; round < 5; round++) {
        first.devices.wake();
        second.devices.wake();
        await pause(20);
    }
    await until(() => isConnected(first) && isConnected(second), 'connected');
    await pause(300);
    assert.equal(isConnected(first) && isConnected(second), true);
    const { events, expected } = await first.devices.test(first.state().devices[0]?.id ?? '');
    assert.equal(events, expected);
});

test('Unpairing: applies at once on both, and the way back is closed', async () => {
    const { first, second } = await paired();
    first.devices.unpair(first.state().devices[0]?.id ?? '');
    assert.equal(first.store.devices.length, 0);
    await until(() => second.state().devices[0]?.state === 'ended', 'heard of it');
    second.devices.wake();
    await pause(150);
    assert.equal(first.state().devices.length, 0);
    assert.equal(second.state().devices[0]?.state, 'ended');
});

test('Unpaired right after pairing, while two connections are crossing: the other one still hears of it', async (context) => {
    context.mock.method(Math, 'random', () => 0);
    for (let round = 0; round < 12; round++) {
        const { first, second } = await paired();
        if (round % 2) second.devices.wake();
        first.devices.unpair(first.state().devices[0]?.id ?? '');
        await until(() => second.state().devices[0]?.state === 'ended', 'heard of it');
        await Promise.all([first.devices.stop(), second.devices.stop()]);
    }
});

test('Unpaired while the other one was away: turned away, and pairing again works', async () => {
    const { first, second } = await paired();
    await second.devices.stop();
    first.devices.unpair(first.state().devices[0]?.id ?? '');
    await second.devices.start();
    await pause(150);
    assert.equal(isConnected(second), false);
    // From the side that still knows the other one, and with its own attempts to reconnect in between.
    second.devices.openPairing();
    void first.devices.pairWith(second.address());
    await until(() => codeOf(first) !== '' && codeOf(second) !== '', 'code');
    first.devices.confirmPairing(codeOf(first));
    second.devices.confirmPairing(codeOf(second));
    await until(() => isConnected(first) && isConnected(second), 'connected again');
    assert.equal(second.store.devices.length, 1);
});

test('A full disk: unpairing and switching off work anyway, and the person hears of it', async () => {
    const { first, second } = await paired();
    // A folder in the place of the temporary file makes every write fail, on every system.
    mkdirSync(join(first.folder, 'devices/devices.json.tmp'));
    first.devices.unpair(first.state().devices[0]?.id ?? '');
    await until(() => second.state().devices[0]?.state === 'ended', 'cut off');
    assert.equal(first.state().problem, 'save');
    await first.devices.switch(false);
    await assert.rejects(dial(createIdentity(), HOST, first.port()));
    rmSync(join(first.folder, 'devices/devices.json.tmp'), { recursive: true });
    first.store.save();
    assert.equal(first.state().problem, null);
});

test('Confirming: only the code that is shown counts', async () => {
    const [first, second] = [device('First'), device('Second')];
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    first.devices.openPairing();
    void second.devices.pairWith(first.address());
    await until(() => codeOf(first) !== '', 'code');
    first.devices.confirmPairing('another');
    assert.equal(first.state().pairing?.phase, 'compare');
});

test('Key: an unreadable one is only replaced if nobody relies on it', async () => {
    const { first } = await paired();
    await first.devices.stop();
    const broken: DeviceVault = { ...vault, open: () => Promise.reject(new Error('locked')) };
    const store = new DeviceStore(first.folder, broken);
    const devices = new Devices({ store, times: QUICK, host: HOST, onChange: () => undefined });
    running.push(devices);
    await devices.start();
    assert.equal(devices.state().problem, 'key');
    assert.deepEqual(devices.state().addresses, []);
    for (const { id } of devices.state().devices) devices.unpair(id);
    await devices.start();
    assert.equal(devices.state().problem, null);
});

test('Times: a sign of life comes well before the silence counts', () => assert.ok(DEVICE_TIMES.beat * 2 < DEVICE_TIMES.silence));
