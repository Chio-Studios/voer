import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { TLSSocket } from 'node:tls';
import type { PairingEnd } from '../../shared/devices.ts';
import type { System } from '../../shared/platform.ts';
import { textOf, type Fields } from '../lib/fields.ts';
import { Channel } from './Channel.ts';

/** What a device says about itself, only after both have confirmed the code or already know each other. */
export interface Introduction {
    name: string;
    system: System;
    port: number;
}

const NONCE = 32;
const HEX = /^[0-9a-f]{64}$/;
export const PAIRING_LIMIT = 4096;
/** No device has a reason to send further ahead than this. */
const MOST_WAITING = 4;

/**
 * Comparing numbers as in Bluetooth. The device that accepts commits to its random number before it knows the other one.
 * Someone in between can therefore not try out until both codes match, one guess in a million remains per attempt.
 */
export const commitment = (acceptor: string, dialer: string, acceptorNonce: string) => createHash('sha256').update(`voer pairing commitment|${acceptor}|${dialer}|${acceptorNonce}`).digest('hex');

export function pairingCode(acceptor: string, dialer: string, acceptorNonce: string, dialerNonce: string): string {
    const digest = createHash('sha256').update(`voer pairing code|${acceptor}|${dialer}|${acceptorNonce}|${dialerNonce}`).digest();
    return String(digest.readUIntBE(0, 6) % 1_000_000).padStart(6, '0');
}

export class PairingError extends Error {
    readonly end: PairingEnd;

    constructor(end: PairingEnd) {
        super(end);
        this.end = end;
    }
}

interface PairingOptions {
    socket: TLSSocket;
    isDialer: boolean;
    own: string;
    other: string;
    introduction: () => Introduction;
    /** Both devices show this code now. Resolves with what the person said here. */
    ask: (code: string) => Promise<boolean>;
    readIntroduction: (message: Fields) => Introduction | undefined;
    stepTakes: number;
    personTakes: number;
}

/** Waits for one message after the other, whatever comes out of turn ends the pairing. */
class Steps {
    readonly channel: Channel;
    private readonly waiting: Fields[] = [];
    private wake: (() => void) | undefined;

    constructor(socket: TLSSocket) {
        this.channel = new Channel(socket, PAIRING_LIMIT, {
            onMessage: (message) => {
                if (this.waiting.length >= MOST_WAITING) return this.channel.close();
                this.waiting.push(message);
                this.wake?.();
            },
            onClose: () => this.wake?.(),
        });
    }

    async next(step: string, takes: number): Promise<Fields> {
        const until = Date.now() + takes;
        while (this.waiting.length === 0) {
            if (!this.channel.isOpen) throw new PairingError('broken');
            const left = until - Date.now();
            if (left <= 0) throw new PairingError('late');
            await new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, left);
                this.wake = () => {
                    clearTimeout(timer);
                    resolve();
                };
            });
        }
        const message = this.waiting.shift() ?? {};
        if (message.step === 'cancel') throw new PairingError('cancelled');
        if (message.step !== step) throw new PairingError('broken');
        return message;
    }

    async nonce(step: string, takes: number): Promise<string> {
        const value = textOf((await this.next(step, takes)).value);
        if (!HEX.test(value)) throw new PairingError('broken');
        return value;
    }
}

async function agree(steps: Steps, { isDialer, own, other, stepTakes }: PairingOptions): Promise<string> {
    const nonce = randomBytes(NONCE).toString('hex');
    const { channel } = steps;
    if (!isDialer) {
        channel.send({ step: 'commit', value: commitment(own, other, nonce) });
        const dialerNonce = await steps.nonce('nonce', stepTakes);
        channel.send({ step: 'reveal', value: nonce });
        return pairingCode(own, other, nonce, dialerNonce);
    }
    const promised = await steps.nonce('commit', stepTakes);
    channel.send({ step: 'nonce', value: nonce });
    const acceptorNonce = await steps.nonce('reveal', stepTakes);
    if (!timingSafeEqual(Buffer.from(promised, 'hex'), Buffer.from(commitment(other, own, acceptorNonce), 'hex'))) throw new PairingError('broken');
    return pairingCode(other, own, acceptorNonce, nonce);
}

/** Ends with what the other device is called, but only if the person has confirmed the same code on both. */
export async function pair(options: PairingOptions): Promise<Introduction> {
    const steps = new Steps(options.socket);
    try {
        const code = await agree(steps, options);
        const confirmed = options.ask(code).then((isSame) => {
            if (!isSame) throw new PairingError('cancelled');
            if (!steps.channel.send({ step: 'confirm', ...options.introduction() })) throw new PairingError('broken');
        });
        const [message] = await Promise.all([steps.next('confirm', options.personTakes), confirmed]);
        const found = options.readIntroduction(message);
        if (!found) throw new PairingError('broken');
        steps.channel.close({ step: 'done' });
        return found;
    } catch (error) {
        steps.channel.close({ step: 'cancel' });
        throw error;
    }
}
