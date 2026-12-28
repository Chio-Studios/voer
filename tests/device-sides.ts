import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach } from 'node:test';
import { OutputLog } from '../src/main/claude/OutputLog.ts';
import { HERE, SizeKeeper } from '../src/main/claude/SizeKeeper.ts';
import { DEVICE_TIMES, Devices } from '../src/main/devices/Devices.ts';
import { DeviceStore } from '../src/main/devices/DeviceStore.ts';
import { Inbox } from '../src/main/devices/Inbox.ts';
import { Operators } from '../src/main/devices/Operators.ts';
import { RemoteTerminals } from '../src/main/devices/RemoteTerminals.ts';
import type { Operator } from '../src/shared/devices.ts';
import type { TerminalSize } from '../src/shared/terminal.ts';
import type { OpenTerminal, Project, SessionSummary } from '../src/shared/types.ts';

/* Two devices in one process, with terminals that only exist as text. */

const HOST = '127.0.0.1';
const vault = { seal: async (text: string) => text, open: async (text: string) => text };
/** Short enough for a test, and long enough that a busy build server does not look like a dead line. */
const times = { ...DEVICE_TIMES, beat: 60, silence: 1500, hello: 1200, retry: [20, 40] };
export const root = mkdtempSync(join(tmpdir(), 'voer-operating-'));
const running: Devices[] = [];
afterEach(() => Promise.all(running.splice(0).map((devices) => devices.stop())));
after(() => rmSync(root, { recursive: true, force: true }));

export async function until(isTrue: () => boolean, what: string): Promise<void> {
    for (const end = Date.now() + 5000; !isTrue(); await new Promise((done) => setTimeout(done, 5))) if (Date.now() > end) assert.fail(`did not happen: ${what}`);
}
export const moment = (ms = 60) => new Promise((done) => setTimeout(done, ms));

/** Terminals without processes: what is written is kept, output comes from the test. */
export class FakeTerminals {
    readonly windows: OpenTerminal[];
    readonly logs = new Map<string, OutputLog>();
    readonly sizes = new Map<string, SizeKeeper>();
    readonly written: string[] = [];
    readonly started: string[] = [];
    onOutput: (id: string) => void = () => undefined;
    onSize: (id: string, size: TerminalSize) => void = () => undefined;

    constructor(windows: OpenTerminal[]) {
        this.windows = windows;
        for (const { id } of windows) this.add(id);
    }

    private add(id: string): void {
        this.logs.set(id, new OutputLog(300_000));
        this.sizes.set(id, new SizeKeeper());
    }

    print(id: string, text: string): void {
        this.logs.get(id)?.add(text);
        this.onOutput(id);
    }

    list = () => this.windows;
    outputOf = (id: string) => this.logs.get(id);
    sizeOf = (id: string) => this.sizes.get(id)?.size;
    owns = (id: string, viewer: string) => this.sizes.get(id)?.owns(viewer) !== false;
    leave = (id: string, viewer: string) => this.sizes.get(id)?.leave(viewer);
    own = (claude: string): OpenTerminal => {
        const known = this.windows.find((entry) => entry.belongsTo === claude);
        if (known) return known;
        const shell: OpenTerminal = { id: 'shell-of', kind: 'shell', cwd: '', title: '', belongsTo: claude, running: false };
        this.windows.push(shell);
        this.add(shell.id);
        return shell;
    };
    start = (id: string, cols: number, rows: number, viewer = HERE): string => {
        const at = this.windows.findIndex((entry) => entry.id === id);
        const window = this.windows[at];
        if (window && !window.running) {
            this.started.push(id);
            this.windows[at] = { ...window, running: true };
        }
        this.resize(id, cols, rows, viewer);
        return '';
    };
    resize = (id: string, cols: number, rows: number, viewer = HERE): void => {
        this.sizes.get(id)?.want(viewer, { cols, rows });
        const size = this.sizeOf(id);
        if (size) this.onSize(id, size);
    };
    write = (id: string, data: string, viewer = HERE): void => {
        this.sizes.get(id)?.typed(viewer);
        this.written.push(`${id}: ${data}`);
    };
}

export const claude = (id: string, more: Partial<OpenTerminal> = {}): OpenTerminal => ({ id, kind: 'claude', cwd: '', title: id, sessionId: `s-${id}`, running: true, ...more });

/** Test files run at the same time, each needs ports of its own. */
let firstPort = 47_950;
export const usePorts = (first: number) => (firstPort = first);

let count = 0;
export function side(name: string, windows: OpenTerminal[] = [], sessions: Partial<SessionSummary>[] = []) {
    const store = new DeviceStore(join(root, `${++count}`), vault);
    store.name = name;
    store.port = firstPort + count;
    const terminals = new FakeTerminals(windows);
    const screen = { text: '', resets: 0, sizes: [] as unknown[], exits: 0, replayed: '' };
    const seen = { operators: [] as Operator[], visits: [] as string[] };
    let operators: Operators | undefined = undefined as Operators | undefined;
    const devices = new Devices({ store, times, host: HOST, onChange: () => {
        tellRights();
        operators?.changed();
    } });
    // In the app `Orders` does this along with the projects.
    const tellRights = () => {
        for (const link of devices.connected()) link.tell('facts', { mayOperate: devices.mayOperate(link.id) });
    };
    const inbox = new Inbox(join(root, `inbox-${count}`));
    operators = new Operators(devices, { sessions: () => sessions as SessionSummary[], projects: () => [{ path: '/shop' } as Project], terminals: terminals as never, startIn: (project) => claude('new', { cwd: project }), inbox, onChange: (list) => (seen.operators = list), onVisit: (_device, title) => seen.visits.push(title) });
    terminals.onOutput = (id) => operators?.output(id);
    terminals.onSize = (id, size) => operators?.sized(id, size);
    const ui = { isStuck: false };
    const remote = new RemoteTerminals(devices, (event, payload) => {
        if (event === 'terminalData' && 'got' in payload && payload.got !== undefined && !ui.isStuck) {
            const { id, got } = payload;
            queueMicrotask(() => remote.drawn(id, got));
        }
        if (event === 'terminalReset') [screen.text, screen.resets] = ['', screen.resets + 1];
        if (event === 'terminalData' && 'data' in payload) screen.text += payload.data;
        if (event === 'terminalData' && 'isReplay' in payload && 'data' in payload) screen.replayed += payload.data;
        if (event === 'terminalSize') screen.sizes.push(payload);
        if (event === 'terminalExit') screen.exits++;
    });
    running.push(devices);
    return { number: count, devices, store, terminals, remote, screen, seen, inbox, ui, operators };
}
export type Side = ReturnType<typeof side>;
const codeOf = ({ devices }: Side) => {
    const { pairing } = devices.state();
    return pairing && 'code' in pairing ? pairing.code : '';
};

export async function pairedSides(first: Side, second: Side): Promise<{ first: string; second: string }> {
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    first.devices.openPairing();
    void second.devices.pairWith(`${HOST}:${first.store.port}`);
    await until(() => codeOf(first) !== '' && codeOf(second) !== '', 'code');
    for (const entry of [first, second]) entry.devices.confirmPairing(codeOf(entry));
    await until(() => first.devices.connected().length === 1 && second.devices.connected().length === 1, 'connected');
    return { first: second.devices.state().devices[0]?.id ?? '', second: first.devices.state().devices[0]?.id ?? '' };
}

