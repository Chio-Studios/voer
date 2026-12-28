import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, request, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { after, test } from 'node:test';
import { MOST_STREAMS } from '../src/main/devices/LinkStreams.ts';
import { PreviewServer } from '../src/main/devices/PreviewServer.ts';
import { PreviewProxy } from '../src/main/devices/PreviewProxy.ts';
import { moment, pairedSides, side, until, usePorts } from './device-sides.ts';

usePorts(48_250);
const servers: Server[] = [];
const proxies: PreviewProxy[] = [];
after(() => {
    for (const server of servers) {
        server.close();
        server.closeAllConnections();
    }
    for (const proxy of proxies) proxy.stop();
});

/** A dev server: pages, large files, uploads and a socket that sends back what it gets. */
async function devServer(): Promise<number> {
    const server = createServer((incoming, response) => {
        if (incoming.url === '/large') return void response.end(Buffer.alloc(3_000_000, 'x'));
        if (incoming.url === '/upload') {
            const hash = createHash('sha256');
            return void incoming.on('data', (data) => hash.update(data)).on('end', () => response.end(hash.digest('hex')));
        }
        response.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['a=1', 'b=2'] });
        response.end(JSON.stringify({ host: incoming.headers.host, url: incoming.url, passed: Object.keys(incoming.headers).filter((name) => name.startsWith('proxy')) }));
    });
    server.on('upgrade', (_incoming: IncomingMessage, socket: Duplex) => {
        socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: echo\r\nConnection: Upgrade\r\n\r\n');
        socket.on('data', (data) => socket.write(data)).on('error', () => undefined);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
}

async function preview() {
    const [mac, pc] = [side('Mac'), side('PC')];
    const { second: pcId } = await pairedSides(mac, pc);
    await moment(80);
    const port = await devServer();
    const open = new Set([port]);
    pc.devices.allowOperating(pc.devices.state().devices[0]?.id ?? '', true);
    const served = new PreviewServer(pc.devices, (link, window, wanted) => pc.devices.mayOperate(link.id) && window === 'w' && open.has(wanted));
    const { streams } = new PreviewServer(mac.devices, () => false);
    const proxy = new PreviewProxy();
    proxies.push(proxy);
    await proxy.start();
    const openTo = (wanted: number) => {
        const link = mac.devices.link(pcId);
        return link ? streams.open(link, { window: 'w', port: wanted }) : Promise.reject(new Error('away'));
    };
    proxy.allow('one', openTo);
    assert.throws(() => proxy.allow('persist:one', openTo));
    const pass = `Basic ${Buffer.from(`one:${proxy.passwordOf('one')}`).toString('base64')}`;
    const get = (url: string, { body, authorization = pass }: { body?: Buffer; authorization?: string } = {}) =>
        new Promise<{ status: number; body: string; headers: IncomingMessage['headers'] }>((resolve, reject) => {
            const outgoing = request({ host: '127.0.0.1', port: proxy.port, path: url, method: body ? 'POST' : 'GET', headers: { host: new URL(url).host, 'proxy-authorization': authorization }, agent: false }, (answer) => {
                const parts: Buffer[] = [];
                answer.on('data', (data) => parts.push(data)).on('end', () => resolve({ status: answer.statusCode ?? 0, body: Buffer.concat(parts).toString(), headers: answer.headers })).on('error', reject);
            });
            outgoing.on('error', reject);
            outgoing.end(body);
        });
    const tunnel = (target: string, authorization = pass) =>
        new Promise<{ status: number; socket: Duplex }>((resolve, reject) => {
            const outgoing = request({ host: '127.0.0.1', port: proxy.port, method: 'CONNECT', path: target, headers: { 'proxy-authorization': authorization }, agent: false });
            outgoing.on('connect', (answer, socket) => resolve({ status: answer.statusCode ?? 0, socket })).on('error', reject).end();
        });
    return { mac, pc, port, open, proxy, served, streams, openTo, get, tunnel };
}

test('A page of the other device under its own address, with cookies, large files and uploads', async () => {
    const { port, get } = await preview();
    const page = await get(`http://localhost:${port}/a?b=1`);
    assert.deepEqual(JSON.parse(page.body), { host: `localhost:${port}`, url: '/a?b=1', passed: [] });
    assert.deepEqual(page.headers['set-cookie'], ['a=1', 'b=2']);
    assert.equal((await get(`http://127.0.0.1:${port}/large`)).body.length, 3_000_000);
    const body = Buffer.alloc(1_500_000, 'abc');
    assert.equal((await get(`http://localhost:${port}/upload`, { body })).body, createHash('sha256').update(body).digest('hex'));
    const many = await Promise.all(Array.from({ length: 40 }, (_entry, index) => get(`http://localhost:${port}/${index}`)));
    assert.deepEqual(many.map(({ body: text }) => JSON.parse(text).url), many.map((_entry, index) => `/${index}`));
});

test('A web socket stays open in both directions', async () => {
    const { port, tunnel } = await preview();
    const { status, socket } = await tunnel(`localhost:${port}`);
    assert.equal(status, 200);
    let text = '';
    socket.on('data', (data) => (text += data));
    socket.write(`GET /hot HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: echo\r\nConnection: Upgrade\r\n\r\n`);
    await until(() => text.includes('101 Switching'), 'upgrade');
    for (const word of ['one', 'two']) {
        socket.write(word);
        await until(() => text.endsWith(word), word);
    }
    socket.destroy();
});

test('Other ports over there, no password, and ways back to this computer lead nowhere', async () => {
    const { port, open, proxy, get, tunnel } = await preview();
    const own = await devServer();
    for (const url of [`http://localhost:${own}/`, `http://127.0.0.1:${own}/`, `http://[::1]:${own}/`, `http://0.0.0.0:${own}/`, `http://x.localhost:${own}/`]) assert.equal((await get(url)).status, 502, url);
    await assert.rejects(tunnel(`localhost:${own}`));
    for (const authorization of ['', 'Basic x', `Basic ${Buffer.from('one:wrong').toString('base64')}`, `Basic ${Buffer.from('two:').toString('base64')}`]) assert.equal((await get(`http://localhost:${port}/`, { authorization })).status, 407);
    assert.equal((await tunnel(`localhost:${port}`, 'Basic x')).status, 407);
    open.delete(port);
    assert.equal((await get(`http://localhost:${port}/`)).status, 502);
    open.add(port);
    assert.equal((await get(`http://localhost:${port}/`)).status, 200);
    proxy.forget('one');
    assert.equal((await get(`http://localhost:${port}/`)).status, 407);
});

test('Taken away or disconnected: open connections end at once', async () => {
    const { mac, pc, port, served, tunnel, get } = await preview();
    const isClosed = async (how: () => void) => {
        const { socket } = await tunnel(`localhost:${port}`);
        let isGone = false;
        socket.on('close', () => (isGone = true)).on('error', () => undefined).resume();
        how();
        await until(() => isGone, 'closed');
    };
    const macId = pc.devices.state().devices[0]?.id ?? '';
    await isClosed(() => {
        pc.devices.allowOperating(macId, false);
        served.changed();
    });
    assert.equal((await get(`http://localhost:${port}/`)).status, 502);
    pc.devices.allowOperating(macId, true);
    await isClosed(() => void pc.devices.stop());
    await until(() => mac.devices.connected().length === 0, 'away');
    assert.equal((await get(`http://localhost:${port}/`)).status, 502);
});

test('Someone who does not read holds up only their own connection, and there is a limit', async () => {
    const { mac, port, openTo, get } = await preview();
    const link = mac.devices.connected()[0];
    const slow = await Promise.all(Array.from({ length: MOST_STREAMS - 4 }, () => openTo(port)));
    for (const stream of slow) stream.write(`GET /large HTTP/1.1\r\nHost: localhost\r\n\r\n`);
    await moment(150);
    assert.equal((await get(`http://localhost:${port}/large`)).body.length, 3_000_000);
    assert.equal(mac.devices.connected()[0], link);
    await assert.rejects(Promise.all(Array.from({ length: 10 }, () => openTo(port))));
    for (const stream of slow) stream.destroy();
    await until(() => slow.every((stream) => stream.destroyed), 'closed');
});
