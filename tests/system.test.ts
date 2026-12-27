import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { explainGitHub, Problems } from '../src/main/app/problems.ts';
import { readSettings as readWidgetSettings, Store } from '../src/main/app/store.ts';
import { findTool, mergePaths } from '../src/main/lib/tools.ts';
import { parseLoad, parseMemory, parseSwap } from '../src/main/platform/mac/processes.ts';
import { loginShell } from '../src/main/platform/mac/shell.ts';
import { Cleanup, findFolders, parseDockerSize, removeFolder } from '../src/main/system/cleanup.ts';
import { parseContainers, parseSize } from '../src/main/system/docker.ts';
import { groupLoad } from '../src/main/system/system.ts';
import type { SessionSummary } from '../src/shared/types.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));


test('System: processes belong to a session, dev server or program', () => {
    const processes = parseLoad(['  10  1  1000  5.0 claude --resume x', '  11 10  2000 10,0 /bin/zsh -c test', '  20  1  4000  0.0 node next dev', '  21 20  1000 50.0 node worker', '  30  1  500  1.0 /Applications/Google Chrome.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper --type=x', '  40  1  100  0.0 /usr/libexec/mds'].join('\n'));
    const service = { port: 3000, pid: 20, command: 'node', cwd: '/p/shop', repo: '/p/shop', title: '', isPage: true, isDev: true };
    const groups = groupLoad(processes, { live: [{ pid: 10, sessionId: 's', status: 'busy', cwd: '/', name: '', version: '' }], sessions: [{ id: 's', title: 'Kasse' } as SessionSummary], services: [service], projectName: () => 'shop', cores: 10 });
    const by = Object.fromEntries(groups.map((group) => [group.label, group]));
    assert.deepEqual(by['Claude: Kasse'], { label: 'Claude: Kasse', cpu: 1.5, memory: 3000 * 1024 });
    assert.equal(by['Dev-Server: shop']?.memory, 5000 * 1024);
    assert.ok(by['Google Chrome'] && by.mds);
    assert.equal(parseMemory('Mach Virtual Memory Statistics: (page size of 16384 bytes)\nAnonymous pages: 100.\nPages purgeable: 10.\nPages wired down: 20.\nPages occupied by compressor: 5.'), 115 * 16384);
    assert.equal(parseSwap('total = 3072.00M  used = 2048.00M  free = 1024.00M'), 2 * 1024 ** 3);
    assert.equal(parseDockerSize('{"Reclaimable":"1GB (5%)","Type":"Images"}\n{"Reclaimable":"16.94GB","Type":"Build Cache"}'.replace('"Type":"Build Cache"', '"Type":"Build Cache"')), 16.94e9);
});

test('Cleaning up: only known throwaway folders, never through links, never while work is going on', async () => {
    const root = join(folder, 'platz');
    const put = (path: string) => {
        mkdirSync(join(root, path), { recursive: true });
        writeFileSync(join(root, path, 'datei'), 'x'.repeat(1000));
    };
    for (const path of ['a/.turbo/cache', 'a/apps/web/.next/dev', 'a/src', 'a/target/release', 'a/target/debug', 'a/node_modules/x/.turbo/cache', 'a/fremd/.git', 'a/fremd/.turbo/cache', 'draussen']) put(path);
    symlinkSync(join(root, 'draussen'), join(root, 'a/verknuepft'));
    const found = findFolders(join(root, 'a'));
    assert.deepEqual(found.map(({ path }) => path.slice(root.length + 3)).sort(), ['.turbo/cache', 'apps/web/.next/dev', 'node_modules', 'target/debug']);
    const turbo = found.find(({ path }) => path.endsWith('.turbo/cache'));
    assert.ok(turbo);
    await assert.rejects(removeFolder(join(root, 'a'), join(root, 'a/src'), turbo.rule));
    await assert.rejects(removeFolder(join(root, 'a'), join(root, 'draussen'), turbo.rule));
    rmSync(join(root, 'a/.turbo'), { recursive: true });
    mkdirSync(join(root, 'a/.turbo'));
    symlinkSync(join(root, 'draussen'), join(root, 'a/.turbo/cache'));
    await assert.rejects(removeFolder(join(root, 'a'), turbo.path, turbo.rule));
    assert.ok(readFileSync(join(root, 'draussen/datei'), 'utf8'));
    const next = found.find(({ path }) => path.endsWith('.next/dev'));
    assert.ok(next);
    await removeFolder(join(root, 'a'), next.path, next.rule);
    assert.deepEqual(findFolders(join(root, 'a')).map(({ path }) => path.slice(root.length + 3)).sort(), ['node_modules', 'target/debug']);
    await assert.rejects(new Cleanup(root).remove('docker', () => false, []));
});

test('Docker: containers with project, state and load', () => {
    const list = [
        { ID: 'a1', Names: 'db', Image: 'postgres', State: 'running', Status: 'Up 2 hours (healthy)', Ports: '0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp', Labels: 'x=1,com.docker.compose.project.working_dir=/p/shop,com.docker.compose.project=shop' },
        { ID: 'b2', Names: 'alt', Image: 'redis', State: 'exited', Status: 'Exited (0) 3 days ago', Ports: '', Labels: '' },
    ];
    const [db, old] = parseContainers(list.map((entry) => JSON.stringify(entry)).join('\n'), JSON.stringify({ Name: 'db', CPUPerc: '2.50%', MemUsage: '155.8MiB / 7.7GiB' }));
    assert.deepEqual([db?.group, db?.folder, db?.health, db?.ports, db?.cpu, db?.isRunning], ['shop', '/p/shop', 'healthy', '5432', 2.5, true]);
    assert.equal(db?.memory, parseSize('155.8MiB'));
    assert.deepEqual([old?.group, old?.isRunning, old?.health, old?.memory], ['', false, 'none', 0]);
});

test('Programs: PATH without duplicates, only shells with matching arguments', () => {
    assert.equal(mergePaths('/a:/b', '~/.dotnet/tools:/a:relativ', '/c'), '/a:/b:/c');
    const bin = join(folder, 'eigene');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'nur-hier'), '');
    assert.equal(findTool('nur-hier', bin), join(bin, 'nur-hier'));
    assert.equal(findTool('nur-hier', '/bin'), undefined);
    assert.deepEqual(['/bin/bash', '/opt/homebrew/bin/fish', ''].map((shell) => loginShell(shell)), ['/bin/bash', '/bin/zsh', '/bin/zsh']);
});

test('Problems: plain words with a solution, once solved they disappear', () => {
    const ids = ['spawn gh ENOENT', 'Resource protected by organization SAML enforcement.', 'Your token has not been granted the required scopes', 'please run:  gh auth login', 'gh: Bad credentials (HTTP 401)', 'API rate limit exceeded', 'dial tcp: lookup api.github.com: no such host', 'kaputt'].map((detail) => explainGitHub(detail).id);
    assert.deepEqual(ids, ['github-missing', 'github-sso', 'github-scopes', 'github-login', 'github-login', 'github-limit', 'github-offline', 'github-other']);
    let calls = 0;
    const problems = new Problems(() => calls++);
    problems.report('projects', new Error('weg'));
    const [first] = problems.list();
    problems.report('projects', new Error('weg'));
    assert.deepEqual([calls, problems.list()[0]?.since, first?.fix?.kind], [1, first?.since, 'setup']);
    problems.set('github', [{ ...explainGitHub('Bad credentials'), detail: 'Bad credentials' }]);
    assert.equal(problems.command('github-login'), 'gh auth login --scopes project');
    assert.throws(() => problems.command('projects'), /nicht mehr/);
    problems.clear('projects');
    problems.clear('github');
    assert.deepEqual(problems.list(), []);
});

test('First start: nothing runs before the setup, existing settings count as set up', () => {
    const fresh = join(folder, 'erster-start');
    const store = new Store(fresh);
    assert.deepEqual([store.settings.isSetUp, store.settings.masterRemote], [false, false]);
    store.saveSettings({ ownerName: 'Kim' });
    assert.equal(new Store(fresh).settings.isSetUp, false);
    store.saveSettings({ isSetUp: true });
    assert.deepEqual([new Store(fresh).settings.isSetUp, new Store(fresh).settings.ownerName], [true, 'Kim']);
    assert.deepEqual([readWidgetSettings({ theme: 'nasa' }).isSetUp, readWidgetSettings({ theme: 'nasa' }).masterRemote], [true, true]);
});
