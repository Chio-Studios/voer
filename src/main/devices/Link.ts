import type { TLSSocket } from 'node:tls';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import { Channel } from './Channel.ts';
import type { Introduction } from './pairing.ts';

/** Goes up when a device could no longer understand an older one. */
export const DEVICE_PROTOCOL = 1;
export const LINK_LIMIT = 1_000_000;
const MOST_AT_ONCE = 32;
const ANSWER_TAKES = 15_000;

export interface LinkTimes {
    /** How often a sign of life goes out. */
    beat: number;
    /** After this much silence the connection counts as gone. */
    silence: number;
    /** How long the other one may take to say hello, or to answer after waking up. */
    hello: number;
}

/** What the other device may ask for. The list is fixed, and the device that is asked decides. */
export type DeviceActions = Record<string, (link: Link, body: Fields) => Promise<Fields> | Fields>;

interface LinkOptions {
    id: string;
    isDialer: boolean;
    introduction: () => Introduction;
    readIntroduction: (message: Fields) => Introduction | undefined;
    actions: DeviceActions;
    /** Looked up again for every question, so that a leftover connection has no rights. */
    mayAsk: (link: Link) => boolean;
    times: LinkTimes;
    onUp: (link: Link, introduction: Introduction) => void;
    onEvent: (link: Link, name: string, body: Fields) => void;
    onDown: (link: Link, reason: LinkEnd) => void;
}

/** `gone`: lost or closed. `unpaired`: ended by the person over there. */
export type LinkEnd = 'gone' | 'unpaired' | 'differs';

interface Question {
    resolve: (body: Fields) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

/** The connection to one paired device. Both sides may ask, answer and report, no matter who has set it up. */
export class Link {
    readonly id: string;
    readonly isDialer: boolean;
    /** The other end, as this device sees it. */
    readonly address: string;
    isUp = false;
    private readonly options: LinkOptions;
    private readonly channel: Channel;
    private readonly questions = new Map<number, Question>();
    private readonly beat: ReturnType<typeof setInterval>;
    private probe: ReturnType<typeof setTimeout> | undefined;
    /** The last sign of life, not the moment someone noticed the silence. */
    heardAt = Date.now();
    /** Whether it ever came up. */
    readonly outcome: Promise<boolean>;
    private decideOutcome: (isUp: boolean) => void = () => undefined;
    private heard = 0;
    private asked = 0;
    private working = 0;
    private end: LinkEnd = 'gone';

    constructor(socket: TLSSocket, options: LinkOptions) {
        this.options = options;
        this.outcome = new Promise((resolve) => (this.decideOutcome = resolve));
        this.id = options.id;
        this.isDialer = options.isDialer;
        this.address = (socket.remoteAddress ?? '').replace(/^::ffff:/i, '');
        this.channel = new Channel(socket, LINK_LIMIT, { onMessage: (message) => this.take(message), onClose: () => this.down() });
        this.beat = setInterval(() => this.look(), options.times.beat);
        this.channel.send({ kind: 'hello', protocol: DEVICE_PROTOCOL, ...options.introduction() });
        this.expectSign();
    }

    /** Rejects if the other device does not answer or refuses. */
    ask(name: string, body: Fields = {}, takes = ANSWER_TAKES): Promise<Fields> {
        const id = ++this.asked;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => this.settle(id, (question) => question.reject(new Error('late'))), takes);
            this.questions.set(id, { resolve, reject, timer });
            if (!this.isUp || !this.channel.send({ kind: 'ask', id, name, body })) this.settle(id, (question) => question.reject(new Error('gone')));
        });
    }

    tell(name: string, body: Fields = {}): void {
        if (this.isUp) this.channel.send({ kind: 'event', name, body });
    }

    /** After waking up a dead connection looks alive for a while, so the other one has to answer soon. */
    check(): void {
        this.channel.send({ kind: 'ping' });
        this.expectSign();
    }

    close(end: LinkEnd = 'gone'): void {
        this.end = end;
        // The last word makes sure that everything sent before still arrives, such as the hello with the version.
        this.channel.close(end === 'gone' ? undefined : { kind: end });
    }

    private expectSign(): void {
        clearTimeout(this.probe);
        const before = this.heard;
        this.probe = setTimeout(() => {
            if (this.heard === before || !this.isUp) this.close();
        }, this.options.times.hello);
    }

    private look(): void {
        if (Date.now() - this.heardAt > this.options.times.silence) this.close();
        else this.channel.send({ kind: 'ping' });
    }

    private down(): void {
        clearInterval(this.beat);
        clearTimeout(this.probe);
        this.isUp = false;
        this.decideOutcome(false);
        for (const id of [...this.questions.keys()]) this.settle(id, (question) => question.reject(new Error('gone')));
        this.options.onDown(this, this.end);
    }

    private settle(id: number, how: (question: Question) => void): void {
        const question = this.questions.get(id);
        if (!question) return;
        clearTimeout(question.timer);
        this.questions.delete(id);
        how(question);
    }

    private take(message: Fields): void {
        this.heardAt = Date.now();
        this.heard++;
        const { kind } = message;
        if (kind === 'unpaired') return this.leave();
        if (!this.isUp) return this.greet(message);
        if (kind === 'ping') this.channel.send({ kind: 'pong' });
        else if (kind === 'event') this.options.onEvent(this, textOf(message.name), isFields(message.body) ? message.body : {});
        else if (kind === 'ask') void this.answer(message);
        else if (kind === 'answer' && typeof message.id === 'number') {
            const body = isFields(message.body) ? message.body : {};
            this.settle(message.id, (question) => (message.isGood === true ? question.resolve(body) : question.reject(new Error(textOf(message.error) || 'refused'))));
        } else if (kind !== 'pong') this.close();
    }

    private leave(): void {
        this.end = 'unpaired';
        this.channel.close();
    }

    private greet(message: Fields): void {
        if (message.kind !== 'hello') return this.close();
        if (message.protocol !== DEVICE_PROTOCOL) return this.close('differs');
        const introduction = this.options.readIntroduction(message);
        if (!introduction) return this.close();
        this.isUp = true;
        this.options.onUp(this, introduction);
        this.decideOutcome(this.isUp);
    }

    private async answer({ id, name, body }: Fields): Promise<void> {
        if (typeof id !== 'number') return this.close();
        if (!this.options.mayAsk(this)) return this.close();
        const refuse = (error: string) => void this.channel.send({ kind: 'answer', id, isGood: false, error });
        const action = Object.hasOwn(this.options.actions, textOf(name)) ? this.options.actions[textOf(name)] : undefined;
        if (!action) return refuse('unknown');
        if (this.working >= MOST_AT_ONCE) return refuse('busy');
        this.working++;
        try {
            const answer = await action(this, isFields(body) ? body : {});
            if (!this.channel.send({ kind: 'answer', id, isGood: true, body: answer })) refuse('too large');
        } catch {
            // What went wrong here in detail is nobody's business over there.
            refuse('failed');
        } finally {
            this.working--;
        }
    }
}
