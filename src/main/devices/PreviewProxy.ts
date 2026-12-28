import { randomBytes, timingSafeEqual } from 'node:crypto';
import { lookup, type LookupAddress } from 'node:dns';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { BlockList, connect, isIP, type LookupFunction } from 'node:net';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream';

const OWN = new BlockList();
OWN.addSubnet('127.0.0.0', 8);
OWN.addSubnet('0.0.0.0', 8);
OWN.addAddress('::1', 'ipv6');
OWN.addAddress('::', 'ipv6');
/** Concern only the way to the proxy. */
const HOP = new Set(['proxy-authorization', 'proxy-connection', 'connection', 'keep-alive', 'proxy-authenticate']);

const plain = (host: string) => host.replace(/^\[|\]$/g, '').toLowerCase();
/** Compares the address and not how it is written: one of IPv4 can also come as one of IPv6. */
const isIn = (list: BlockList, address: string) => isIP(address) !== 0 && list.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');
const isOwnAddress = (address: string) => isIn(OWN, address);
/** What a page calls its own computer. For a page of another device that is the other device. */
const isThere = (host: string) => host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.test') || isOwnAddress(host);

/** Under its address in the network this computer is meant as well, and what runs here is not what the page asks for. */
function isThisComputer(address: string): boolean {
    const own = new BlockList();
    for (const entry of Object.values(networkInterfaces()).flatMap((entries) => entries ?? [])) own.addAddress(entry.address, entry.family === 'IPv6' ? 'ipv6' : 'ipv4');
    return isOwnAddress(address) || isIn(own, address);
}

/** A name that leads back to this computer would reach what runs here instead of over there. */
const outside: LookupFunction = (host, options, done) => {
    lookup(host, { ...options, all: true }, (error, found: LookupAddress[]) => {
        const [first] = found ?? [];
        if (error || !first || found.some(({ address }) => isThisComputer(address))) return done(error ?? Object.assign(new Error('own address'), { code: 'ENOTFOUND' }), '', 4);
        if (options.all) (done as unknown as (error: null, found: LookupAddress[]) => void)(null, found);
        else done(null, first.address, first.family);
    });
};

export function plainHeaders(rawHeaders: string[]): Record<string, string | string[]> {
    const found: Record<string, string[]> = {};
    for (let at = 0; at + 1 < rawHeaders.length; at += 2) {
        const name = rawHeaders[at] ?? '';
        if (!HOP.has(name.toLowerCase())) (found[name] ??= []).push(rawHeaders[at + 1] ?? '');
    }
    // Node wants `host` as plain text, and only some headers may come more than once.
    return Object.fromEntries(Object.entries(found).map(([name, values]) => [name, values.length === 1 ? (values[0] ?? '') : values]));
}

type Open = (port: number) => Promise<Duplex>;

interface Pass {
    password: string;
    /** One per window, the latest first. They share their sign-ins, but each may reach other ports. */
    ways: Map<string, Open>;
}

const MOST_WAYS = 20;

/**
 * The way of a preview to the servers of another device. The page keeps its address, `localhost` just means the other computer.
 * It only listens on this computer, and without the password of a preview it does nothing, so other programs cannot use it.
 */
export class PreviewProxy {
    port = 0;
    private readonly server: Server;
    private readonly passes = new Map<string, Pass>();
    private opening: Promise<void> | undefined;

    constructor() {
        this.server = createServer((incoming, response) => void this.forward(incoming, response).catch(() => this.fail(response)));
        this.server.on('connect', (incoming, socket, head) => void this.tunnel(incoming, socket, head).catch(() => socket.destroy()));
        this.server.on('clientError', (_error, socket) => socket.destroy());
    }

    private fail(response: ServerResponse): void {
        if (response.headersSent) response.destroy();
        else response.writeHead(502, { 'content-type': 'text/plain' }).end();
    }

    start(): Promise<void> {
        this.opening ??= new Promise((resolve, reject) => {
            this.server.once('error', reject);
            this.server.listen(0, '127.0.0.1', () => {
                const address = this.server.address();
                this.port = typeof address === 'object' && address ? address.port : 0;
                resolve();
            });
        });
        return this.opening;
    }

    stop(): void {
        this.passes.clear();
        this.server.close();
        this.server.closeAllConnections();
    }

    /** A colon would end the name when signing in. */
    allow(name: string, window: string, open: Open): void {
        if (name.includes(':')) throw new Error('no colon');
        const { password = randomBytes(24).toString('hex'), ways = new Map<string, Open>() } = this.passes.get(name) ?? {};
        const others = [...ways].filter(([known]) => known !== window).slice(0, MOST_WAYS - 1);
        this.passes.set(name, { password, ways: new Map([[window, open], ...others]) });
    }

    forget(name: string): void {
        this.passes.delete(name);
    }

    passwordOf(name: string): string | undefined {
        return this.passes.get(name)?.password;
    }

    private async open({ ways }: Pass, port: number): Promise<Duplex> {
        for (const way of ways.values()) {
            const stream = await way(port).catch(() => undefined);
            if (stream) return stream;
        }
        throw new Error('refused');
    }

    private passFor({ headers }: IncomingMessage): Pass | undefined {
        const [name = '', password = ''] = Buffer.from(/^Basic (.+)$/i.exec(headers['proxy-authorization'] ?? '')?.[1] ?? '', 'base64').toString().split(':');
        const pass = this.passes.get(name);
        return pass && password.length === pass.password.length && timingSafeEqual(Buffer.from(password), Buffer.from(pass.password)) ? pass : undefined;
    }

    private async forward(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
        const pass = this.passFor(incoming);
        if (!pass) return void response.writeHead(407, { 'proxy-authenticate': 'Basic realm="voer"' }).end();
        const url = URL.canParse(incoming.url ?? '') ? new URL(incoming.url ?? '') : undefined;
        if (url?.protocol !== 'http:') return this.fail(response);
        const [host, port] = [plain(url.hostname), Number(url.port) || 80];
        const way = isThere(host) ? await this.open(pass, port).then((stream) => ({ createConnection: () => stream as never })) : { host, port, lookup: outside };
        if (!isThere(host) && isThisComputer(host)) return this.fail(response);
        const outgoing = request({ ...way, method: incoming.method, path: url.pathname + url.search, headers: plainHeaders(incoming.rawHeaders), setHost: false });
        outgoing.on('response', (answer) => {
            try {
                response.writeHead(answer.statusCode ?? 502, answer.statusMessage, plainHeaders(answer.rawHeaders));
            } catch {
                // A status no server should send. Uncaught it would end the whole app.
                answer.destroy();
                return this.fail(response);
            }
            pipeline(answer, response, () => undefined);
        });
        outgoing.on('error', () => this.fail(response));
        response.on('close', () => outgoing.destroy());
        pipeline(incoming, outgoing, () => undefined);
    }

    private async tunnel(incoming: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
        socket.on('error', () => socket.destroy());
        const pass = this.passFor(incoming);
        if (!pass) return void socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="voer"\r\nContent-Length: 0\r\n\r\n');
        const [, name = '', digits = ''] = /^(.+):(\d{1,5})$/.exec(incoming.url ?? '') ?? [];
        const [host, port] = [plain(name), Number(digits)];
        const way = isThere(host) ? await this.open(pass, port) : await this.reach(host, port);
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) way.write(head);
        // One side may be done with sending and still wait for the answer.
        pipeline(way, socket, (error) => error && way.destroy());
        pipeline(socket, way, (error) => error && socket.destroy());
        socket.on('close', () => way.destroy());
        way.on('close', () => socket.destroy());
    }

    private reach(host: string, port: number): Promise<Duplex> {
        if (isThisComputer(host)) return Promise.reject(new Error('own address'));
        return new Promise((resolve, reject) => {
            const socket = connect({ host, port, lookup: outside });
            socket.once('error', reject);
            socket.once('connect', () => resolve(socket.off('error', reject).on('error', () => socket.destroy())));
        });
    }
}
