import { constants, X509Certificate } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import { connect, createServer as createTlsServer, type Server as TlsServer, type TLSSocket } from 'node:tls';
import { DEVICE_PORT } from '../../shared/devices.ts';
import { deviceId, type Identity } from './certificate.ts';
import { isNear } from './local-net.ts';

const MOST_STRANGERS = 8;
const HANDSHAKE_TAKES = 5000;
/** A second app on the same computer takes the next port. */
const PORTS = 10;

/** Certificates are compared by their key afterwards, no authority vouches for them. */
const tlsOptions = ({ key, certificate }: Identity) => ({ key, cert: certificate, minVersion: 'TLSv1.3' as const, requestCert: true, rejectUnauthorized: false, secureOptions: constants.SSL_OP_NO_TICKET });

/** Who is at the other end, proven by the handshake. */
function peerOf(socket: TLSSocket): string | undefined {
    const certificate = socket.getPeerX509Certificate();
    return certificate && deviceId(certificate);
}

export const ownId = ({ certificate }: Identity) => deviceId(new X509Certificate(certificate));

/** Takes connections from the local network and passes on only those that have proven a key. */
export class Listener {
    port = 0;
    private readonly gate: Server;
    private readonly tls: TlsServer;
    /** Not known yet who they are. */
    private readonly strangers = new Set<Socket>();

    constructor(identity: Identity, onDevice: (socket: TLSSocket, id: string) => void) {
        this.tls = createTlsServer({ ...tlsOptions(identity), handshakeTimeout: HANDSHAKE_TAKES }, (socket) => {
            for (const stranger of this.strangers) if (stranger.remotePort === socket.remotePort && stranger.remoteAddress === socket.remoteAddress) this.strangers.delete(stranger);
            socket.on('error', () => socket.destroy());
            const id = peerOf(socket);
            if (id) onDevice(socket, id);
            else socket.destroy();
        });
        this.tls.on('tlsClientError', (_error, socket) => socket.destroy());
        this.gate = createServer((socket) => {
            socket.on('error', () => socket.destroy());
            if (!isNear(socket.remoteAddress ?? '') || this.strangers.size >= MOST_STRANGERS) return void socket.destroy();
            this.strangers.add(socket);
            socket.once('close', () => this.strangers.delete(socket));
            this.tls.emit('connection', socket);
        });
    }

    async open(wanted: number, host: string): Promise<void> {
        const ports = [...new Set([wanted, ...Array.from({ length: PORTS }, (_entry, index) => DEVICE_PORT + index)])];
        for (const port of ports) {
            if (!(await this.tryPort(port, host))) continue;
            this.port = port;
            this.gate.on('error', () => undefined);
            return;
        }
        throw new Error('no free port');
    }

    private tryPort(port: number, host: string): Promise<boolean> {
        return new Promise((resolve) => {
            const end = (isListening: boolean) => {
                this.gate.off('error', fail).off('listening', listen);
                resolve(isListening);
            };
            const fail = () => end(false);
            const listen = () => end(true);
            this.gate.once('error', fail).once('listening', listen).listen({ port, host, exclusive: true });
        });
    }

    close(): void {
        this.gate.close();
        for (const socket of this.strangers) socket.destroy();
        this.tls.close();
    }
}

/** Resolves once the handshake is through, with the proven id of whoever is there. */
export function dial(identity: Identity, address: string, port: number): Promise<{ socket: TLSSocket; id: string }> {
    return new Promise((resolve, reject) => {
        const socket = connect({ ...tlsOptions(identity), host: address, port });
        const fail = () => {
            clearTimeout(timer);
            socket.destroy();
            reject(new Error('unreachable'));
        };
        const timer = setTimeout(fail, HANDSHAKE_TAKES);
        socket.on('error', fail);
        socket.once('close', fail);
        socket.once('secureConnect', () => {
            clearTimeout(timer);
            socket.off('error', fail);
            socket.off('close', fail);
            socket.on('error', () => socket.destroy());
            const id = peerOf(socket);
            if (id) resolve({ socket, id });
            else fail();
        });
    });
}
