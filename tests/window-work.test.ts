import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeviceActions, Link } from '../src/main/devices/Link.ts';
import type { Devices } from '../src/main/devices/Devices.ts';
import { RemoteWork } from '../src/main/devices/RemoteWork.ts';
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
        state: () => ({ sessions: [{ id: 's', repos: ['/api', '/plain'] }], projects: [{ path: '/shop', name: 'shop', branch: 'main', changed: 2, ahead: 1 }], statuses: [{ sessionId: 's', model: 'Opus', contextUsed: 40, contextTokens: 4, contextSize: 10 }, { sessionId: 'other', model: 'x' }] }) as unknown as Snapshot,
        windowFor: (_link, id) => (id === 'w' ? window : undefined),
        isRepo: (path) => path !== '/plain',
        work: async (session) => (asked.push(`work ${session}`), { startedAt: 1 } as never),
        diff: async (repo, scope, work) => (asked.push(`diff ${repo} ${scope} ${work ? 'work' : ''}`), { repo, scope, title: 'since', files: [{ path: 'a.ts', status: 'added', added: 1, removed: 0, binary: false }] }),
        patch: async (repo, scope, path) => (asked.push(`patch ${repo} ${scope} ${path}`), '@@ -0,0 +1 @@\n+one'),
        commits: async (repo, amount) => (asked.push(`commits ${repo} ${amount}`), { kind: 'unpushed', total: 1, commits: [{ sha: SHA, subject: 'one', author: 'Kim', at: 5, isMerge: false }] }),
        step: async (session, step) => (asked.push(`step ${session} ${step}`), { input: 'in', output: 'out' }),
        ...more,
    };
    new WindowWork({ add: (topic: { actions?: DeviceActions }) => (actions = topic.actions ?? {}) } as unknown as Devices, access);
    const ask = async (name: string, body: object) => JSON.parse(JSON.stringify(await actions[name]?.(link, JSON.parse(JSON.stringify(body)))));
    return { asked, ask, remote: new RemoteWork({ link: (id: string) => (id === 'pc' ? { ask } : undefined) } as unknown as Devices) };
}

test('Diff, commits, steps and context of a window over there', async () => {
    const { remote, asked } = ends();
    const { repos, status } = await remote.info('pc/w');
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
    assert.match(await remote.patch('pc/w', '/shop', 'working', 'a'), /\n@@ .+ @@$/);
    const { files, title } = await remote.diff('pc/w', '/shop', 'working');
    assert.deepEqual([files.length, files[0], title], [2000, { path: 'x', status: 'modified', added: 0, removed: 0, binary: false }, 'a b']);
    assert.deepEqual(await remote.commits('pc/w', '/shop', 1), { kind: 'alone', commits: [], total: 0 });
});
