import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { DEVICE_TIMES, Devices } from '../src/main/devices/Devices.ts';
import { DeviceStore } from '../src/main/devices/DeviceStore.ts';
import { detailToShare, readDetail, readShared, sessionsToShare, SharedSessions } from '../src/main/devices/SharedSessions.ts';
import { remoteKey, type RemoteSession } from '../src/shared/devices.ts';
import type { SessionDetail, SessionSummary, Snapshot } from '../src/shared/types.ts';

const HOST = '127.0.0.1';
const vault = { seal: async (text: string) => text, open: async (text: string) => text };
const times = { ...DEVICE_TIMES, beat: 40, silence: 400, hello: 300, retry: [20, 40] };
const root = mkdtempSync(join(tmpdir(), 'voer-shared-'));
const running: Devices[] = [];
afterEach(() => Promise.all(running.splice(0).map((devices) => devices.stop())));
after(() => rmSync(root, { recursive: true, force: true }));

const session = (id: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, title: `Title ${id}`, cwd: 'C:\\Games', repos: ['C:\\Games\\Ghosts'], startedAt: 1, updatedAt: 2, toolCount: 3, messageCount: 4, mix: [1, 2, 3, 4, 5], topTools: [['Bash', 3]], usage: {}, lastText: 'done', lastStep: 'reads', state: 'busy', external: false, terminalId: `t-${id}`, ...more });
type State = Pick<Snapshot, 'sessions' | 'terminals' | 'projects' | 'statuses' | 'settings'>;
const world = (sessions: SessionSummary[]): State => ({ sessions, terminals: [], projects: [], statuses: [], settings: { workspace: 'C:\\Games' } as Snapshot['settings'] });
const talk = (...texts: string[]): SessionDetail => ({ id: 's', steps: [{ id: '1', at: 1, tool: 'Read', label: 'a.ts', state: 'ok', images: 2 }], shots: [{ stepId: '1', from: 'claude', index: 0, at: 1, label: '' }], messages: texts.map((text, at) => ({ at, from: 'claude', text })), ports: [3000] });

async function until(isTrue: () => boolean, what: string): Promise<void> {
    for (const end = Date.now() + 5000; !isTrue(); await new Promise((done) => setTimeout(done, 5))) if (Date.now() > end) assert.fail(`did not happen: ${what}`);
}

let count = 0;
function side(name: string, state: State) {
    const store = new DeviceStore(join(root, `${++count}`), vault);
    store.name = name;
    store.port = 47_850 + count;
    const seen = { remotes: [] as RemoteSession[], details: [] as SessionDetail[], asked: [] as string[], isFocused: true };
    const own = { state, detail: talk('Hello') };
    const devices = new Devices({ store, times, host: HOST, onChange: () => shared?.publish() });
    let shared: SharedSessions | undefined = undefined as SharedSessions | undefined;
    shared = new SharedSessions(devices, { state: () => own.state, detail: async (id) => (seen.asked.push(id), own.detail), onRemotes: (remotes) => (seen.remotes = remotes), onDetail: (detail) => seen.details.push(detail), isFocused: () => seen.isFocused });
    running.push(devices);
    return { devices, store, shared, seen, own };
}
type Side = ReturnType<typeof side>;
const codeOf = ({ devices }: Side) => {
    const { pairing } = devices.state();
    return pairing && 'code' in pairing ? pairing.code : '';
};

async function pairedSides(first: Side, second: Side): Promise<void> {
    await Promise.all([first.devices.switch(true), second.devices.switch(true)]);
    first.devices.openPairing();
    void second.devices.pairWith(`${HOST}:${first.store.port}`);
    await until(() => codeOf(first) !== '' && codeOf(second) !== '', 'code');
    for (const entry of [first, second]) entry.devices.confirmPairing(codeOf(entry));
    await until(() => first.devices.connected().length === 1 && second.devices.connected().length === 1, 'connected');
}

test('What is shared: open sessions with their own path, without master, workers and ended ones', () => {
    const state = world([session('a'), session('w', { lead: 'a' }), session('m', { terminalId: 't' }), session('e', { state: 'ended' })]);
    state.terminals = [{ id: 't', kind: 'claude', cwd: '', title: '', sessionId: 'm', role: 'master', running: true }];
    const list = sessionsToShare(state);
    assert.deepEqual(list.map(({ id }) => id), ['a']);
    assert.equal(list[0]?.folder, 'C:\\Games\\Ghosts');
    assert.equal(list[0]?.workers, 1);
    assert.deepEqual(readShared(JSON.parse(JSON.stringify(list))), list);
    state.sessions = [session('m', { terminalId: 't', previous: 'm1' }), session('m1', { state: 'ended', previous: 'm0' }), session('m0', { state: 'ended' }), session('start', { state: 'ended', cwd: 'C:\\Games' }), session('e', { state: 'ended', cwd: 'C:\\Games\\Ghosts' })].map((entry) => (entry.id.startsWith('m') ? { ...entry, cwd: 'C:\\Elsewhere' } : entry));
    assert.deepEqual(sessionsToShare(state, true).map(({ id }) => id), ['e']);
});

test('From another device: wrong shapes are left out or cut, never taken over', () => {
    assert.deepEqual(readShared('x'), []);
    assert.deepEqual(readShared([null, 1, { id: '../x', state: 'busy' }, { id: 'a', state: 'flying' }]), []);
    const [read] = readShared([{ id: 'a', state: 'busy', title: 'x'.repeat(9999), mix: 'no', topTools: [1, ['Bash', -4]], updatedAt: '7', github: 'javascript:alert(1)', context: 900, evil: true }]);
    assert.equal(read?.title.length, 200);
    assert.deepEqual([read?.mix, read?.topTools, read?.updatedAt, read?.github, read?.context], [[0, 0, 0, 0, 0], [['Bash', 0]], 0, '', 100]);
    assert.equal('evil' in (read ?? {}), false);
    assert.equal(readShared([{ id: 'a', state: 'busy' }, { id: 'a', state: 'busy' }]).length, 1);
    assert.deepEqual(readDetail('k', { messages: 'x', steps: [3] }), { id: 'k', messages: [], steps: [], shots: [], ports: [] });
});

test('A long conversation fits into one message, the end stays', () => {
    const long = talk(...Array.from({ length: 300 }, (_entry, index) => `${index} ${'ö'.repeat(9000)}`));
    const shared = detailToShare(long);
    assert.ok(Buffer.byteLength(JSON.stringify(shared)) < 900_000);
    assert.match(readDetail('k', shared).messages.at(-1)?.text ?? '', /^299 /);
    assert.doesNotMatch(JSON.stringify(shared), /3000|shots/);
});

test('Both see the sessions of the other one, changes follow by themselves', async () => {
    const [mac, pc] = [side('Mac', world([session('m1')])), side('PC', world([session('p1')]))];
    await pairedSides(mac, pc);
    await until(() => mac.seen.remotes.length === 1 && pc.seen.remotes.length === 1, 'sessions');
    assert.deepEqual([mac.seen.remotes[0]?.deviceName, mac.seen.remotes[0]?.id, mac.seen.remotes[0]?.folder], ['PC', 'p1', 'C:\\Games\\Ghosts']);
    pc.own.state = world([session('p1', { state: 'asks' }), session('p2')]);
    pc.shared.changed();
    await until(() => mac.seen.remotes.length === 2 && mac.seen.remotes[0]?.state === 'asks', 'change');
    pc.devices.rename('Tower');
    await until(() => mac.seen.remotes[0]?.deviceName === 'Tower', 'new name');
});

test('Reading along: only while someone looks, and only what is on the list', async () => {
    const [mac, pc] = [side('Mac', world([])), side('PC', world([session('p1'), session('secret', { lead: 'p1' })]))];
    await pairedSides(mac, pc);
    await until(() => mac.seen.remotes.length === 1, 'sessions');
    const id = mac.seen.remotes[0]?.deviceId ?? '';
    assert.deepEqual(pc.seen.asked, []);
    mac.shared.watch([remoteKey(id, 'p1'), remoteKey(id, 'secret'), remoteKey(id, 'nothing')]);
    await until(() => mac.seen.details.length === 1, 'conversation');
    assert.equal(mac.seen.details[0]?.id, remoteKey(id, 'p1'));
    pc.own.detail = talk('Hello', 'More');
    pc.own.state = world([session('p1', { messageCount: 5 })]);
    pc.shared.changed();
    await until(() => mac.seen.details.at(-1)?.messages.length === 2, 'live');
    mac.shared.watch([]);
    await new Promise((done) => setTimeout(done, 60));
    const asked = pc.seen.asked.length;
    pc.own.state = world([session('p1', { messageCount: 6 })]);
    pc.shared.changed();
    await until(() => mac.seen.remotes[0]?.messageCount === 6, 'card follows');
    assert.equal(pc.seen.asked.length, asked);
    assert.deepEqual([...new Set(pc.seen.asked)], ['p1']);
});

test('Finished over there: waiting until someone has looked at it here, and again after the next time', async () => {
    const [mac, pc] = [side('Mac', world([])), side('PC', world([session('p1', { state: 'done' })]))];
    await pairedSides(mac, pc);
    const state = () => mac.seen.remotes[0]?.state;
    await until(() => state() === 'done', 'finished');
    const tell = (...now: Parameters<typeof session>) => {
        pc.own.state = world([session(...now)]);
        pc.shared.changed();
    };
    mac.shared.watch([mac.seen.remotes[0]?.key ?? '']);
    assert.equal(state(), 'ready');
    assert.equal(pc.own.state.sessions[0]?.state, 'done');
    mac.shared.watch([]);
    tell('p1', { state: 'busy' });
    await until(() => state() === 'busy', 'works again');
    tell('p1', { state: 'done', updatedAt: 9 });
    await until(() => state() === 'done', 'finished again');
    mac.shared.watch([mac.seen.remotes[0]?.key ?? '']);
    mac.seen.isFocused = false;
    tell('p1', { state: 'busy' });
    await until(() => state() === 'busy', 'works once more');
    tell('p1', { state: 'done', updatedAt: 12 });
    await until(() => state() === 'done', 'finished while nobody looked');
    mac.shared.seeWatched();
    assert.equal(state(), 'ready');
    tell('p1', { state: 'asks', updatedAt: 13 });
    await until(() => state() === 'asks', 'a question waits until it is answered');
});

test('Without a connection the last state stays, unpaired or switched off nothing does', async () => {
    const [mac, pc] = [side('Mac', world([])), side('PC', world([session('p1')]))];
    await pairedSides(mac, pc);
    await until(() => mac.seen.remotes.length === 1, 'sessions');
    const { key = '', deviceId = '' } = mac.seen.remotes[0] ?? {};
    mac.shared.watch([key]);
    await until(() => mac.seen.details.length === 1, 'conversation');
    await pc.devices.stop();
    await until(() => mac.seen.remotes[0]?.isAway === true, 'gray');
    assert.equal(mac.seen.remotes[0]?.title, 'Title p1');
    mac.shared.watch([key]);
    assert.equal(mac.seen.details.length, 2);
    await pc.devices.start();
    await until(() => mac.seen.remotes[0]?.isAway === false, 'back');
    mac.devices.unpair(deviceId);
    assert.deepEqual(mac.seen.remotes, []);
    await until(() => pc.devices.state().devices[0]?.state === 'ended', 'ended there');
    assert.deepEqual(pc.seen.remotes, []);
});
