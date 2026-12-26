import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Hints } from '../src/main/claude/hints.ts';
import { Master, type MasterAccess } from '../src/main/claude/master.ts';
import { awaitsTrust, isInProject, isTrusted, memoryFolder, projectSettings, skillArgs } from '../src/main/claude/workplace.ts';
import type { OpenTerminal, SessionSummary } from '../src/shared/types.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workplace-'))));
after(() => rmSync(folder, { recursive: true, force: true }));

test('Only Claude windows with a project are bound, never the master', () => {
    const at = (cwd: string, more: Partial<OpenTerminal> = {}) => isInProject({ kind: 'claude', cwd, ...more }, '/U/k/Developer');
    assert.equal(at('/U/k/Developer/projects/shop'), true);
    assert.equal(at('/U/k/Developer'), false);
    assert.equal(at('/U/k'), false);
    assert.equal(at('/U/k/Developer/projects/shop', { role: 'master' }), false);
    assert.equal(at('/U/k/Developer/projects/shop', { kind: 'shell' }), false);
});

test('In a project: write lock on, knowledge, memory and temporary files stay open', () => {
    const claude = join(folder, 'claude');
    mkdirSync(claude);
    const settings = { workspace: '/U/k/Developer', knowledgeRoots: ['/U/k/Developer/wissen'], dayFolder: '', staysInProject: true };
    const places = { claude, data: folder, scratch: '/tmp/claude-1' };
    const memory = join(claude, 'projects/-U-k-Developer/memory');
    assert.equal(memoryFolder(claude, settings.workspace), memory);
    assert.deepEqual(projectSettings('/U/k/Developer/projects/shop', settings, places), {
        autoMemoryDirectory: memory,
        permissions: { additionalDirectories: ['/U/k/Developer/wissen', memory, '/tmp/claude-1', '/U/k/Developer/worktrees/shop'], blockWritesOutsideWorkingDirectories: true },
    });
    const free = projectSettings('/U/k/Developer/projects/shop', { ...settings, staysInProject: false }, places) as { permissions: object };
    assert.equal('blockWritesOutsideWorkingDirectories' in free.permissions, false);
    writeFileSync(join(claude, 'settings.json'), JSON.stringify({ autoMemoryDirectory: '~/eigenes' }));
    assert.equal('autoMemoryDirectory' in projectSettings('/U/k/Developer/projects/shop', settings, places), false);
});

test('Skills from the start folder come along as a plugin of their own, but only if the person trusts it', () => {
    const claude = join(folder, 'vertrauen/.claude');
    const places = { claude, data: join(folder, 'daten'), scratch: '' };
    const workspace = join(folder, 'ws');
    const trust = (path: string, isAccepted: boolean) => writeFileSync(`${claude}.json`, JSON.stringify({ projects: { [path]: { hasTrustDialogAccepted: isAccepted } } }));
    mkdirSync(claude, { recursive: true });
    trust(workspace, true);
    assert.deepEqual(skillArgs(workspace, places), []);
    assert.equal(awaitsTrust(workspace, claude), false);
    mkdirSync(join(workspace, '.claude/skills'), { recursive: true });

    trust(workspace, false);
    assert.deepEqual([skillArgs(workspace, places), awaitsTrust(workspace, claude)], [[], true]);
    trust(folder, true);
    const [flag, plugin = ''] = skillArgs(workspace, places);
    assert.deepEqual([flag, awaitsTrust(workspace, claude)], ['--plugin-dir', false]);
    assert.equal(readlinkSync(join(plugin, 'skills')), join(workspace, '.claude/skills'));
    assert.equal((JSON.parse(readFileSync(join(plugin, '.claude-plugin/plugin.json'), 'utf8')) as { name: string }).name, 'voer');
    // A folder of a similar name is not one above it.
    trust(`${workspace.slice(0, -1)}`, true);
    assert.equal(isTrusted(claude, workspace), false);

    trust(folder, true);
    const other = join(folder, 'ws2');
    mkdirSync(join(other, '.claude/skills'), { recursive: true });
    skillArgs(other, places);
    assert.equal(readlinkSync(join(plugin, 'skills')), join(other, '.claude/skills'));
    assert.ok(existsSync(join(workspace, '.claude/skills')));
});

test('Hints for the master survive a restart and count as done after reading', () => {
    const path = join(folder, 'hints.json');
    new Hints(path).add({ from: 'Shop', project: 'app', text: 'Preise dort auch in Cent' });
    assert.throws(() => new Hints(path).add({ from: 'Shop', project: '', text: ' ' }));
    assert.match(new Hints(path).take(), /not a task[\s\S]*“Shop”, concerns app: Preise/);
    assert.equal(new Hints(path).take(), '');
});

test('The master starts a second session in a project only on purpose', () => {
    const shop = join(folder, 'shop');
    mkdirSync(join(shop, '.git'), { recursive: true });
    const started: string[] = [];
    const access: MasterAccess = {
        sessions: () => [{ id: 's1', title: 'Warenkorb', state: 'ready' } as SessionSummary],
        terminals: () => [{ id: 't1', kind: 'claude', cwd: shop, title: '', sessionId: 's1', running: true }],
        messages: async () => [],
        deliver: () => undefined,
        startClaude: (project, draft) => (started.push(`${project} ${draft}`), { id: 't2', kind: 'claude', cwd: project, title: '', sessionId: 's2', running: false }),
        wake: () => undefined,
        projectRoots: () => [folder],
        ownerName: () => 'Kim',
        title: () => 'M',
        takeHints: () => '',
    };
    const master = new Master(access);
    assert.throws(() => master.start(shop, 'Bau das', true), /“Warenkorb” is already open in shop \[s1\]/);
    master.start(shop, 'Bau das', true, true);
    assert.deepEqual(started, [`${shop} Bau das`]);
});
