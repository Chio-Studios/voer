import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Store } from '../src/main/app/store.ts';
import { resumeInTurn, takeResumeList } from '../src/main/claude/resume.ts';
import { Terminals } from '../src/main/claude/terminals.ts';
import type { OpenTerminal } from '../src/shared/types.ts';

const folder = mkdtempSync(join(tmpdir(), 'workspace-resume-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const NOW = 1_800_000_000_000;
const terminal = (id: string, more: Partial<OpenTerminal> = {}): OpenTerminal => ({ id, kind: 'claude', cwd: folder, title: id, sessionId: `s-${id}`, running: false, ...more });
const quiet = { onData: () => undefined, onExit: () => undefined, onChange: () => undefined };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('Note after the update: valid once and only briefly', () => {
    const path = join(folder, 'merker.json');
    const put = (value: unknown) => writeFileSync(path, JSON.stringify(value));
    assert.deepEqual(takeResumeList(path, NOW), []);
    put({ at: NOW - 60_000, terminals: ['a', 'b', 'a', 7] });
    assert.deepEqual(takeResumeList(path, NOW), ['a', 'b']);
    assert.deepEqual([existsSync(path), takeResumeList(path, NOW)], [false, []]);
    for (const stale of [{ at: NOW - 11 * 60_000, terminals: ['a'] }, { at: NOW + 5000, terminals: ['a'] }, { terminals: ['a'] }, 'kaputt']) {
        put(stale);
        assert.deepEqual([takeResumeList(path, NOW), existsSync(path)], [[], false]);
    }
});

test('Carrying on: one after the other, only what was noted, running ones stay untouched', async () => {
    const all = [terminal('a'), terminal('angehalten'), terminal('b', { running: true }), terminal('c'), terminal('d', { kind: 'shell' })];
    const log: string[] = [];
    const ready = new Set<string>();
    await resumeInTurn(['a', 'b', 'weg', 'c', 'd'], {
        terminals: () => all,
        start: (id) => void log.push(id),
        isReady: (id) => ready.has(id),
        isStopped: () => false,
        sleep: async () => {
            log.push('wartet');
            if (log.length > 2) ready.add(log.findLast((entry) => entry !== 'wartet') ?? '');
        },
    });
    assert.deepEqual(log, ['a', 'wartet', 'wartet', 'c', 'wartet', 'd']);

    const started: string[] = [];
    await resumeInTurn(['a', 'c'], { terminals: () => all, start: (id) => void started.push(id), isReady: () => false, isStopped: () => started.length > 0, sleep: async () => undefined });
    assert.deepEqual(started, ['a']);
});

test('Waiting text survives a restart, a task to be sent does not', () => {
    const terminals = new Terminals([terminal('a'), terminal('b')], quiet, () => false, () => []);
    terminals.handOver('a', 'Erstens');
    terminals.handOver('a', 'Zweitens');
    terminals.deliver('b', 'Vom Master', true);
    assert.throws(() => terminals.deliver('a', 'x', true), /anderer Text/);
    assert.throws(() => terminals.handOver('b', 'x'), /anderer Text/);
    const store = new Store(join(folder, 'daten'));
    store.saveTerminals(terminals.saved());
    assert.deepEqual(new Store(join(folder, 'daten')).terminals.map(({ id, draft }) => [id, draft]), [['a', 'Erstens\n\nZweitens'], ['b', undefined]]);
});

test('Waking a paused session: the text only arrives once Claude Code is ready and asks nothing', async () => {
    const [bin, got] = [join(folder, 'bin'), join(folder, 'eingabe')];
    mkdirSync(bin);
    writeFileSync(join(bin, 'claude'), `#!${process.execPath}\nprocess.stdin.setRawMode(true);process.stdin.on('data', (data) => require('fs').appendFileSync(${JSON.stringify(got)}, data));require('fs').writeFileSync(${JSON.stringify(got)}, '');`, { mode: 0o755 });
    writeFileSync(join(folder, '.zshrc'), `export PATH="${bin}:$PATH"\n`);
    const before = { ZDOTDIR: process.env.ZDOTDIR, SHELL: process.env.SHELL };
    Object.assign(process.env, { ZDOTDIR: folder, SHELL: '/bin/zsh' });
    let now: string | undefined;
    const terminals = new Terminals([terminal('a')], quiet, () => false, () => [], () => now);
    try {
        terminals.deliver('a', 'Mach weiter', true);
        terminals.start('a', 80, 24);
        for (let round = 0; round < 100 && !existsSync(got); round++) await sleep(50);
        let pid = 0;
        terminals.ownerOf((entry) => (pid = entry) > 0);
        const live = (status: string) => [{ pid, sessionId: 's-a', status, name: '', cwd: folder, version: '' }];
        terminals.followSessions([]);
        assert.deepEqual([terminals.isHeldAtStart('a'), terminals.isHeldAtStart('a', Date.now() + 60_000)], [false, true]);
        terminals.followSessions(live('waiting'));
        assert.equal(terminals.isHeldAtStart('a', Date.now() + 60_000), false);
        await sleep(1100);
        assert.deepEqual([terminals.isReady('a'), readFileSync(got, 'utf8')], [false, '']);
        terminals.followSessions(live('idle'));
        terminals.followSessions(live('idle'));
        for (let round = 0; round < 60 && !readFileSync(got, 'utf8').endsWith('\r'); round++) await sleep(50);
        assert.equal(readFileSync(got, 'utf8'), '\x1b[200~Mach weiter\x1b[201~\r');
        const live2 = (status: string, promptedAt = 0) => live(status).map((entry) => ({ ...entry, promptedAt }));
        const type = (...keys: string[]) => keys.forEach((key) => terminals.write('a', key));
        // A version that does not say when a prompt went off: only from resting to working after Enter.
        assert.equal(terminals.hasInput('a'), true);
        terminals.followSessions(live2('busy'));
        assert.equal(terminals.hasInput('a'), false);
        type('x', '\r');
        terminals.followSessions(live2('busy'));
        assert.equal(terminals.hasInput('a'), true);
        // Shift and Enter, a backslash or a menu: nothing went off, whatever Claude does in the meantime.
        for (const keys of [['!', 'rm', '\x1b\r'], ['\\', '\r'], ['@', '\r']]) {
            const before = Date.now() - 1000;
            type(...keys);
            for (const status of ['busy', 'idle', 'busy', 'waiting', 'idle']) terminals.followSessions(live2(status, before));
            assert.equal(terminals.hasInput('a'), true, keys.join());
        }
        type('\r');
        terminals.followSessions(live2('busy', Date.now()));
        assert.equal(terminals.hasInput('a'), false);
        // Typed again right after Enter: that is new, even if the prompt before went off.
        type('one', '\r', 'two');
        terminals.followSessions(live2('busy', Date.now()));
        assert.equal(terminals.hasInput('a'), true);
        type('\r');
        terminals.followSessions(live2('busy', Date.now()));
        // The status right now decides, not the last round.
        terminals.followSessions(live2('waiting', 1));
        now = 'waiting';
        type('1');
        assert.equal(terminals.hasInput('a'), false);
        type('\r', '!');
        assert.equal(terminals.hasInput('a'), true, 'right after the answer');
        now = 'idle';
        type('y');
        assert.equal(terminals.hasInput('a'), true);
        await sleep(50);
    } finally {
        terminals.stopAll();
        for (const [name, value] of Object.entries(before)) value === undefined ? delete process.env[name] : (process.env[name] = value);
    }
});

test('Terminal in the Claude window: a free one moves in, stays there after the restart and closes along', () => {
    const shell = (id: string, title: string) => ({ ...terminal(id), kind: 'shell' as const, sessionId: undefined, cwd: '/p/laden', project: '/p/laden', title }) as unknown as ReturnType<typeof terminal>;
    const claude = (id: string) => ({ ...terminal(id), cwd: '/p/laden', project: '/p/laden' });
    const terminals = new Terminals([claude('c1'), claude('c2'), shell('dev', 'laden: pnpm dev'), shell('frei', 'laden')], quiet, () => false, () => []);
    assert.equal(terminals.own('c1').id, 'frei');
    assert.equal(terminals.own('c1').id, 'frei');
    const second = terminals.own('c2');
    assert.deepEqual([second.kind, second.project, second.belongsTo, second.id === 'frei'], ['shell', '/p/laden', 'c2', false]);
    assert.throws(() => terminals.own('dev'), /nicht mehr offen/);
    const store = new Store(join(folder, 'umschalten'));
    store.saveTerminals([...terminals.saved(), { ...shell('waise', 'laden'), belongsTo: 'weg' }]);
    const loaded = new Store(join(folder, 'umschalten')).terminals;
    assert.deepEqual(loaded.map(({ id, belongsTo }) => [id, belongsTo]).filter(([id]) => id === 'frei' || id === 'waise'), [['frei', 'c1'], ['waise', undefined]]);
    terminals.release(second.id);
    terminals.close('c2');
    terminals.close('c1');
    assert.deepEqual(terminals.list().map(({ id }) => id), ['dev', second.id]);
});
