import { spawn, type ChildProcess } from 'node:child_process';
import type { ScreenSize, Simulator, SimulatorApp, SimulatorInput } from '../../shared/simulator.ts';
import { AxeLine, axePath, FrameReader } from './axe.ts';
import { run } from '../lib/run.ts';
import type { Rectangle } from '../app/store.ts';
import { isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const XCRUN = '/usr/bin/xcrun';
const UDID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;
const STREAM = ['--format', 'raw', '--fps', '30', '--quality', '72', '--scale', '0.6'];
const RESTART_AFTER = 1500;
const UNSEEN = 10_000;
const simctl = (args: string[], timeout?: number) => run(XCRUN, ['simctl', ...args], timeout ? { timeout } : {});

const STATES: Record<string, Simulator['state']> = { Booted: 'on', Shutdown: 'off' };
const RANK: Record<Simulator['state'], number> = { on: 0, changing: 1, off: 2 };

export function parseSimulators(output: string): Simulator[] {
    const answer: unknown = JSON.parse(output);
    const devices = isFields(answer) && isFields(answer.devices) ? answer.devices : {};
    const found = Object.entries(devices).flatMap(([runtime, entries]) => {
        const [, name = '', version = ''] = /SimRuntime\.([A-Za-z]+)-([\d-]+)$/.exec(runtime) ?? [];
        return (Array.isArray(entries) ? entries.filter(isFields) : []).map((entry): Simulator => ({ udid: String(entry.udid), name: String(entry.name), system: `${name} ${version.replaceAll('-', '.')}`, state: STATES[String(entry.state)] ?? 'changing' }));
    });
    return found.sort((a, b) => RANK[a.state] - RANK[b.state]);
}

interface Stream {
    process: ChildProcess | undefined;
    /** When someone last said that they are still watching. */
    seenAt: number;
    last: Buffer | undefined;
}

/** Xcode simulators: start, watch and use. Images only run as long as someone is watching. */
export class Simulators {
    private readonly lines = new Map<string, AxeLine>();
    private readonly streams = new Map<string, Stream>();
    private readonly onFrame: (udid: string, data: Buffer) => void;

    constructor(onFrame: (udid: string, data: Buffer) => void) {
        this.onFrame = onFrame;
    }

    /** Empty if there is no Xcode on this Mac. */
    async list(): Promise<Simulator[]> {
        return parseSimulators(await simctl(['list', '-j', 'devices', 'available']).catch(() => '{}'));
    }

    async boot(udid: string): Promise<void> {
        await simctl(['boot', check(udid)], 60_000);
        await simctl(['bootstatus', udid, '-b'], 180_000);
    }

    async shutdown(udid: string): Promise<void> {
        this.lines.get(check(udid))?.close();
        this.lines.delete(udid);
        await simctl(['shutdown', udid], 60_000);
    }

    async apps(udid: string): Promise<SimulatorApp[]> {
        return parseApps(await simctl(['listapps', check(udid)]));
    }

    async launch(udid: string, app: string): Promise<void> {
        if (!/^[\w.-]+$/.test(app)) throw new Error(t.app.unknownApp);
        await simctl(['launch', check(udid), app], 30_000);
    }

    async send(udid: string, input: SimulatorInput): Promise<void> {
        await this.line(udid).send(input);
    }

    async size(udid: string): Promise<ScreenSize> {
        const { activeScreen } = await this.line(udid).ask('displays');
        if (!isFields(activeScreen)) throw new Error(t.app.theSimulatorIsNotShowing);
        return { width: Number(activeScreen.width), height: Number(activeScreen.height), rotation: Number(activeScreen.rotation) || 0 };
    }

    /** What is at a spot: kind, label and frame. */
    async describe(udid: string, x: number, y: number): Promise<{ text: string; rect?: Rectangle }> {
        const found = await this.line(udid).ask(`describe-ui --point ${Math.round(x)},${Math.round(y)}`);
        const words = [found.type ?? found.role, found.AXLabel, found.AXUniqueId].filter((word): word is string => typeof word === 'string' && word !== '');
        const [left, top, width, height] = (String(found.AXFrame).match(/-?[\d.]+/g) ?? []).map(Number);
        const rect = left !== undefined && top !== undefined && width && height ? { x: left, y: top, width, height } : undefined;
        return { text: [...new Set(words)].join(', ').replace(/\s+/g, ' ').slice(0, 300), ...(rect ? { rect } : {}) };
    }

    async screenshot(udid: string, path: string): Promise<void> {
        await simctl(['io', check(udid), 'screenshot', '--type=png', path], 20_000);
    }

    /** Keeps the stream alive. A closed window no longer reports, then it ends by itself. */
    watch(udid: string): Buffer | undefined {
        const stream = this.streams.get(check(udid)) ?? { process: undefined, seenAt: 0, last: undefined };
        const isNew = !this.streams.has(udid);
        stream.seenAt = Date.now();
        this.streams.set(udid, stream);
        if (isNew) this.startStream(udid, stream);
        return stream.last;
    }

    private isWatched(udid: string, stream: Stream): boolean {
        return this.streams.get(udid) === stream && Date.now() - stream.seenAt < UNSEEN;
    }

    private endStream(udid: string, stream: Stream): void {
        this.streams.delete(udid);
        stream.process?.kill('SIGTERM');
    }

    stop(): void {
        for (const line of this.lines.values()) line.close();
        for (const stream of this.streams.values()) stream.process?.kill('SIGTERM');
        this.streams.clear();
    }

    private startStream(udid: string, stream: Stream): void {
        const reader = new FrameReader();
        const child = spawn(axePath(), ['stream-video', '--udid', udid, ...STREAM], { stdio: ['ignore', 'pipe', 'ignore'] });
        stream.process = child;
        child.stdout.on('data', (chunk: Buffer) => {
            try {
                if (!this.isWatched(udid, stream)) return this.endStream(udid, stream);
                for (const frame of reader.read(chunk)) {
                    if (stream.last?.equals(frame)) continue;
                    stream.last = Buffer.from(frame);
                    this.onFrame(udid, stream.last);
                }
            } catch {
                child.kill('SIGTERM');
            }
        });
        child.on('error', () => undefined);
        child.on('exit', () => {
            stream.process = undefined;
            // The stream breaks off when booting or rotating, as long as someone is watching it continues.
            setTimeout(() => {
                if (this.isWatched(udid, stream)) this.startStream(udid, stream);
                else if (this.streams.get(udid) === stream) this.streams.delete(udid);
            }, RESTART_AFTER);
        });
    }

    private line(udid: string): AxeLine {
        const open = this.lines.get(check(udid));
        if (open?.isOpen) return open;
        const line = new AxeLine(udid);
        this.lines.set(udid, line);
        return line;
    }
}

function check(udid: string): string {
    if (!UDID.test(udid)) throw new Error(t.app.unknownSimulator);
    return udid;
}

/** Only self-installed apps from the list of simctl. */
export function parseApps(list: string): SimulatorApp[] {
    const readable = (text: string) => text.replace(/\\U([0-9a-f]{4})/gi, (_all, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
    return list.split(/\n {4}(?=")/).flatMap((block) => {
        const value = (key: string) => new RegExp(`\\b${key} = "?([^";\\n]+)"?;`).exec(block)?.[1]?.trim() ?? '';
        return value('ApplicationType') === 'User' ? [{ id: value('CFBundleIdentifier'), name: readable(value('CFBundleDisplayName') || value('CFBundleName')) }] : [];
    });
}
