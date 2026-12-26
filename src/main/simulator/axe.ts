import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { SIMULATOR_KEYS, type SimulatorInput } from '../../shared/simulator.ts';
import { findTool } from '../lib/tools.ts';
import { isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const ANSWER_WITHIN = 15_000;

export function axePath(): string {
    const path = findTool('axe');
    if (!path) throw new Error(t.app.theProgramAxeIsMissing);
    return path;
}

/** Strings in single quotes; an apostrophe gets a piece of its own. */
function typeCommands(text: string): string[] {
    return text
        .replace(/\r\n?/g, '\n')
        .split(/(\n|'+)/)
        .filter(Boolean)
        .map((part) => (part === '\n' ? `key ${SIMULATOR_KEYS.Enter}` : part.startsWith("'") ? `type "${part}"` : `type -- '${part.replace(/[\x00-\x1f\x7f]/g, '')}'`));
}

/** An input as lines for `axe serve`. Everything is put together anew so that no foreign line can ever arise. */
export function inputCommands(input: SimulatorInput): string[] {
    const at = (value: number) => {
        if (!Number.isFinite(value)) throw new Error(t.app.invalidSpot);
        return Math.max(0, Math.round(value * 10) / 10);
    };
    switch (input.kind) {
        case 'tap':
            return [`tap -x ${at(input.x)} -y ${at(input.y)}`];
        case 'down':
        case 'move':
            return [`touch -x ${at(input.x)} -y ${at(input.y)} --down`];
        case 'up':
            return [`touch -x ${at(input.x)} -y ${at(input.y)} --up`];
        case 'swipe':
            return [`swipe --start-x ${at(input.x)} --start-y ${at(input.y)} --end-x ${at(input.toX)} --end-y ${at(input.toY)} --duration 0.2`];
        case 'text':
            return typeCommands(String(input.text).slice(0, 5000));
        case 'key':
            return [`key ${SIMULATOR_KEYS[input.key] ?? SIMULATOR_KEYS.Escape}`];
        case 'button':
            return [`button ${input.button === 'lock' ? 'lock' : 'home'}`];
        case 'rotate':
            return ['rotate left'];
    }
}

/** The open line to a simulator. Commands run one after the other, answers come in the same order. */
export class AxeLine {
    private readonly process: ChildProcess;
    private readonly waiting: ((answer: unknown) => void)[] = [];
    private queue: Promise<unknown> = Promise.resolve();
    private latestMove: SimulatorInput | undefined;
    isOpen = true;

    constructor(udid: string) {
        this.process = spawn(axePath(), ['serve', '--udid', udid], { stdio: ['pipe', 'pipe', 'ignore'] });
        const lines = createInterface({ input: this.process.stdout ?? process.stdin });
        // The first line only reports that the line is ready.
        this.waiting.push(() => undefined);
        lines.on('line', (line) => this.waiting.shift()?.(JSON.parse(line)));
        const end = () => {
            this.isOpen = false;
            for (const resolve of this.waiting.splice(0)) resolve(undefined);
        };
        this.process.on('exit', end);
        this.process.on('error', end);
        this.process.stdin?.on('error', end);
    }

    /** If a movement is still waiting, only the newest counts; otherwise the finger would lag behind the mouse. */
    send(input: SimulatorInput): Promise<unknown> {
        if (input.kind !== 'move') return this.enqueue(inputCommands(input));
        const isQueued = this.latestMove !== undefined;
        this.latestMove = input;
        if (isQueued) return this.queue;
        return this.chain(async () => {
            const move = this.latestMove;
            this.latestMove = undefined;
            if (move) for (const command of inputCommands(move)) await this.run(command);
        });
    }

    async ask(command: string): Promise<Record<string, unknown>> {
        const answer = await this.chain(() => this.run(command));
        const data = isFields(answer) && isFields(answer.data) ? answer.data : {};
        if (!isFields(answer) || answer.didError !== false) {
            const reason = isFields(answer) && isFields(answer.error) ? String(answer.error.message) : t.app.theSimulatorIsNotResponding;
            throw new Error(reason);
        }
        return isFields(data.result) ? data.result : {};
    }

    close(): void {
        this.isOpen = false;
        this.process.kill('SIGTERM');
    }

    private enqueue(commands: string[]): Promise<unknown> {
        return this.chain(async () => {
            for (const command of commands) await this.run(command);
        });
    }

    private chain<T>(work: () => Promise<T>): Promise<T> {
        const next = this.queue.then(work);
        this.queue = next.catch(() => undefined);
        return next;
    }

    private run(command: string): Promise<unknown> {
        if (!this.isOpen) return Promise.resolve(undefined);
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                // If an answer is missing, none of the following ones match their command any more.
                this.close();
                resolve(undefined);
            }, ANSWER_WITHIN);
            this.waiting.push((answer) => {
                clearTimeout(timer);
                resolve(answer);
            });
            this.process.stdin?.write(`${command}\n`);
        });
    }
}

const HEADER = 4;
const MAX_FRAME = 30_000_000;

/** Splits the stream of length and image; an image arrives in arbitrary pieces. */
export class FrameReader {
    private rest: Buffer = Buffer.alloc(0);

    read(chunk: Buffer): Buffer[] {
        this.rest = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
        const frames: Buffer[] = [];
        while (this.rest.length >= HEADER) {
            const length = this.rest.readUInt32BE(0);
            if (length > MAX_FRAME) throw new Error(t.app.theImageStreamIsMixed);
            if (this.rest.length < HEADER + length) break;
            frames.push(this.rest.subarray(HEADER, HEADER + length));
            this.rest = this.rest.subarray(HEADER + length);
        }
        return frames;
    }
}
