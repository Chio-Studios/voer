import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceActions, Link } from '../src/main/devices/Link.ts';
import type { Devices } from '../src/main/devices/Devices.ts';
import { RemoteWork } from '../src/main/devices/RemoteWork.ts';
import { LastAnswers } from '../src/renderer/lib/last-answers.ts';
import { parsePatch } from '../src/renderer/lib/diff.ts';
import { fitting, WindowWork, type WindowWorkAccess } from '../src/main/devices/WindowWork.ts';
import type { OpenTerminal, Snapshot } from '../src/shared/types.ts';

const SHA = 'a'.repeat(40);
const link = { id: 'pc' } as Link;

/** Both ends without a network: what one asks, the other answers after a trip through JSON. */
function ends(more: Partial<WindowWorkAccess> = {}) {
    let actions: DeviceActions = {};
    const asked: string[] = [];
    const window: OpenTerminal = { id: 'w', kind: 'claude', cwd: '/home', title: '', sessionId: 's', project: '/shop', running: true };
    const access: WindowWorkAccess = {
        state: () => ({ sessions: [{ id: 's', repos: ['/api', '/plain'] }], projects: [{ path: '/shop', name: 'shop', branch: 'main', changed: 2, ahead: 1 }], statuses: [{ sessionId: 's', model: 'Opus', contextUsed: 40, contextTokens: 4, contextSize: 10 }, { sessionId: 'other', model: 'x' }], services: [{ port: 3000, title: 'Shop', repo: '/shop', isPage: true }, { port: 5432, title: '', repo: '/other', isPage: false }, { port: 4000, title: '', repo: '/elsewhere', isPage: false }], shells: [{ sessionId: 's', ports: [4000] }], pages: [{ terminalId: 'w', url: 'http://localhost:3000/a', title: 'A', note: '', at: 3 }, { terminalId: 'w', url: 'https://example.com/', title: 'B', note: '', at: 2 }, { terminalId: 'x', url: 'http://localhost:1/', title: 'C', note: '', at: 1 }], settings: { workspace: '/work' } }) as unknown as Snapshot,
        windowFor: (_link, id) => (id === 'w' ? window : undefined),
        isRepo: (path) => path !== '/plain',
        work: async (session) => (asked.push(`work ${session}`), { startedAt: 1 } as never),
        diff: async (repo, scope, work) => (asked.push(`diff ${repo} ${scope} ${work ? 'work' : ''}`), { repo, scope, title: 'since', files: [{ path: 'a.ts', status: 'added', added: 1, removed: 0, binary: false }] }),
        patch: async (repo, scope, path) => (asked.push(`patch ${repo} ${scope} ${path}`), '@@ -0,0 +1 @@\n+one'),
        picture: async (repo, scope, path, side) => (asked.push(`picture ${repo} ${scope} ${path} ${side}`), side === 'before' ? undefined : { type: 'image/png', data: Buffer.alloc(1_200_000, 7) }),
        commits: async (repo, amount) => (asked.push(`commits ${repo} ${amount}`), { kind: 'unpushed', total: 1, commits: [{ sha: SHA, subject: 'one', author: 'Kim', at: 5, isMerge: false }] }),
        step: async (session, step) => (asked.push(`step ${session} ${step}`), { input: 'in', output: 'out' }),
        ...more,
    };
    const work = new WindowWork({ add: (topic: { actions?: DeviceActions }) => (actions = topic.actions ?? {}) } as unknown as Devices, access);
    const ask = async (name: string, body: object) => JSON.parse(JSON.stringify(await actions[name]?.(link, JSON.parse(JSON.stringify(body)))));
    return { asked, ask, work, remote: new RemoteWork({ link: (id: string) => (id === 'pc' ? { ask } : undefined) } as unknown as Devices) };
}

test('Diff, commits, steps and context of a window over there', async () => {
    const { remote, asked, work } = ends();
    const { repos, status, services, pages } = await remote.info('pc/w');
    assert.deepEqual([services.map(({ port }) => port), pages.map(({ url }) => url)], [[3000, 4000], ['http://localhost:3000/a']]);
    assert.deepEqual([3000, 4000, 5432, 22].map((port) => work.mayReach(link, 'w', port)), [true, true, false, false]);
    assert.equal(work.mayReach(link, 'other', 3000), false);
    assert.deepEqual(repos, [{ path: '/shop', name: 'shop', branch: 'main', changed: 2, ahead: 1 }, { path: '/api', name: '', branch: '', changed: 0, ahead: 0 }]);
    assert.deepEqual([status?.model, status?.contextUsed, status?.week], ['Opus', 40, undefined]);
    assert.equal((await remote.diff('pc/w', '/api', 'session')).files[0]?.path, 'a.ts');
    assert.match(await remote.patch('pc/w', '/shop', 'working', 'a.ts'), /\+one$/);
    assert.equal((await remote.commits('pc/w', '/shop', 50)).commits[0]?.sha, SHA);
    assert.deepEqual(await remote.step('pc/w', '1'), { input: 'in', output: 'out' });
    assert.deepEqual(asked, ['work s', 'diff /api session work', 'patch /shop working a.ts', 'commits /shop 50', 'step s 1']);
});

test('Only repos of the session, only known scopes, only windows this device may use', async () => {
    const { remote, asked } = ends();
    await assert.rejects(remote.diff('pc/w', '/etc', 'working'));
    await assert.rejects(remote.diff('pc/w', '/plain', 'working'));
    await assert.rejects(remote.commits('pc/w', '/home', 5));
    await assert.rejects(remote.diff('pc/other', '/shop', 'working'));
    await assert.rejects(remote.info('mac/w'));
    for (const scope of ['commit:--output=x', 'commit:HEAD', '--all']) await assert.rejects(remote.diff('pc/w', '/shop', scope as never));
    assert.deepEqual(asked, []);
});

test('What does not fit is cut between two lines, and wrong shapes are left out', async () => {
    const long = `${'"\u001b" '.repeat(20)}\n`.repeat(40_000);
    const cut = fitting(long);
    assert.ok(cut.isCut && Buffer.byteLength(JSON.stringify(cut.text)) <= 800_000 && !cut.text.endsWith('\n'));
    assert.ok(Buffer.byteLength(JSON.stringify(cut.text)) > 780_000);
    assert.deepEqual(fitting('short'), { text: 'short', isCut: false });
    const { remote } = ends({ patch: async () => long, diff: async (repo, scope) => ({ repo, scope, title: 'a\nb', files: Array.from({ length: 5000 }, () => ({ path: 'x', status: 'flying', added: -1, removed: 'no', binary: 1 })) as never }), commits: async () => ({ kind: 'odd', total: 'x', commits: [{ sha: '--exec' }, 7] }) as never });
    assert.match(await remote.patch('pc/w', '/shop', 'working', 'a'), /\n@@ -0,0 \+0,0 @@ .+$/);
    assert.equal(parsePatch(await remote.patch('pc/w', '/shop', 'working', 'a')).at(-1)?.kind, 'hunk');
    const { files, title, isCut } = await remote.diff('pc/w', '/shop', 'working');
    assert.equal(isCut, true);
    assert.deepEqual([files.length, files[0], title], [2000, { path: 'x', status: 'modified', added: 0, removed: 0, binary: false }, 'a b']);
    assert.deepEqual(await remote.commits('pc/w', '/shop', 1), { kind: 'alone', commits: [], total: 0 });
});

test('Many files at once are asked for one after the other, and one that fails does not block the rest', async () => {
    let [now, most] = [0, 0];
    const { remote } = ends({ patch: async (_repo, _scope, path) => {
        most = Math.max(most, ++now);
        await new Promise((done) => setTimeout(done, 2));
        now--;
        if (path === '3') throw new Error('broken');
        return path;
    } });
    const answers = await Promise.allSettled(Array.from({ length: 40 }, (_entry, index) => remote.patch('pc/w', '/shop', 'working', `${index}`)));
    assert.equal(answers.filter(({ status }) => status === 'fulfilled').length, 39);
    assert.ok(most <= 6, String(most));
});

test('Without a connection the last answer stays, with one an error is an error', async () => {
    const last = new LastAnswers(30);
    const fail = () => Promise.reject(new Error('gone'));
    assert.equal(await last.ask('a', () => false, async () => 'first'), 'first');
    assert.equal(await last.ask('a', () => true, fail), 'first');
    await assert.rejects(last.ask('a', () => false, fail));
    await assert.rejects(last.ask('b', () => true, fail));
    await last.ask('b', () => false, async () => 'x'.repeat(25));
    await assert.rejects(last.ask('a', () => true, fail));
});

test('A picture comes in parts and whole, a missing side is said, and an older device leads to the note', async () => {
    const { remote, asked } = ends();
    const picture = await remote.image('pc/w', '/shop', 'working', 'a.png', 'after');
    assert.ok(picture && 'url' in picture);
    assert.equal(picture.size, 1_200_000);
    assert.equal(picture.url, `data:image/png;base64,${Buffer.alloc(1_200_000, 7).toString('base64')}`);
    // Read once, however many parts it takes.
    assert.equal(asked.filter((entry) => entry.startsWith('picture')).length, 1);
    assert.equal(await remote.image('pc/w', '/shop', 'working', 'a.png', 'before'), null);
    await assert.rejects(remote.image('pc/w', '/etc', 'working', 'a.png', 'after'));
    await assert.rejects(remote.image('pc/other', '/shop', 'working', 'a.png', 'after'));
    const old = new RemoteWork({ link: () => ({ ask: () => Promise.reject(new Error('unknown')) }) } as unknown as Devices);
    assert.deepEqual(await old.image('pc/w', '/shop', 'working', 'a.png', 'after'), { reason: 'other', size: 0 });
});

test('A picture that is too large, not fetched, or no picture at all', async () => {
    const answer = async (picture: Awaited<ReturnType<WindowWorkAccess['picture']>>) => ends({ picture: async () => picture }).remote.image('pc/w', '/shop', 'working', 'a.png', 'after');
    assert.deepEqual(await answer({ type: 'image/png', data: Buffer.alloc(10_000_001) }), { reason: 'large', size: 10_000_001 });
    assert.deepEqual(await answer({ reason: 'lfs', size: 5 }), { reason: 'lfs', size: 5 });
    assert.deepEqual(await answer({ type: 'text/html', data: Buffer.from('<script>') }), { reason: 'other', size: 8 });
});
