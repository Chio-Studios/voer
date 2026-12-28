import { createServer } from 'node:http';
import { isSignedOut, makeFolders } from '../src/main/app/setup.ts';
import { foldersOn, startFolder } from '../src/main/app/store.ts';
import { padFolder } from '../src/main/widgets/pads.ts';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { startPlace } from '../src/main/app/start-place.ts';
import { createKnown } from '../src/main/app/known.ts';
import { heldBack, trustRepos } from '../src/main/lib/git-guard.ts';
import { run } from '../src/main/lib/run.ts';
import { editorCommand, installedEditors } from '../src/main/platform/mac/editors.ts';
import { countDays, diffOverview, filePatch, inside, parseStatus, projectName, readCommits, readProject, repoOf } from '../src/main/projects/git.ts';
import { findRepositories } from '../src/main/projects/projects.ts';
import { parseFolders, parseListeners } from '../src/main/platform/mac/processes.ts';
import { isClaude, isDevServer, readServices, serverKind } from '../src/main/projects/services.ts';
import { addWorktree } from '../src/main/projects/worktrees.ts';
import type { GitHubTask } from '../src/shared/github.ts';
import type { Snapshot } from '../src/shared/types.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));


test('A worktree belongs to its main project', async () => {
    const main = join(folder, 'projects/studio/laden/source');
    const tree = join(folder, 'laden-neu');
    mkdirSync(main, { recursive: true });
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: main, stdio: 'pipe' });
    git('init', '-q');
    git('commit', '-qm', 'erster', '--allow-empty');
    git('worktree', 'add', '-q', '-b', 'neu', tree);
    assert.ok(findRepositories([main], []).some((path) => path.endsWith('/laden-neu')));
    const project = await readProject(tree);
    assert.match(project.worktreeOf ?? '', /projects\/studio\/laden\/source$/);
    assert.equal(project.name, 'laden › laden-neu');
    assert.equal(project.branch, 'neu');
});

test('Project names from any folder', () => {
    assert.deepEqual(projectName('/U/f/Developer/projects/studio/shop/source'), { name: 'shop', group: 'studio' });
    assert.deepEqual(projectName('/U/f/Developer/projects/studio/blog/source/web'), { name: 'blog web', group: 'studio' });
    assert.deepEqual(projectName('/U/f/code/laden'), { name: 'laden', group: '' });
    assert.deepEqual(projectName('/U/f/Developer/projects/laden'), { name: 'laden', group: '' });
    assert.deepEqual(projectName('/U/f/Developer/projects/laden/source'), { name: 'laden', group: '' });
    assert.deepEqual(projectName('/U/f/Developer/projects/studio/laden'), { name: 'laden', group: 'studio' });
    assert.deepEqual(parseStatus('# branch.head main\n# branch.ab +3 -1\n1 .M x\n? y\n'), { branch: 'main', changed: 2, ahead: 3, behind: 1 });
});

const sum = (days: number[]) => days.reduce((total, amount) => total + amount, 0);

test('Diff: changed, new, deleted, last commit, repo without a remote', async () => {
    const repo = join(folder, 'repo');
    mkdirSync(join(repo, 'ordner'), { recursive: true });
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo });
    git('init', '-q');
    writeFileSync(join(repo, 'ä b.txt'), 'eins\nzwei\n');
    writeFileSync(join(repo, 'weg.txt'), 'x\n');
    assert.equal((await diffOverview(repo, 'working')).files.length, 2);
    git('add', '.');
    git('commit', '-qm', 'erster');
    writeFileSync(join(repo, 'ä b.txt'), 'eins\ndrei\n');
    writeFileSync(join(repo, 'ordner/neu.ts'), 'a\nb\n');
    rmSync(join(repo, 'weg.txt'));
    const { files } = await diffOverview(repo, 'working');
    assert.deepEqual(files.map(({ path, status, added, removed }) => [path, status, added, removed]).sort(), [['ordner/neu.ts', 'untracked', 2, 0], ['weg.txt', 'deleted', 0, 1], ['ä b.txt', 'modified', 1, 1]].sort());
    assert.match(await filePatch(repo, 'working', 'ä b.txt'), /-zwei\n\+drei/);
    assert.match(await filePatch(repo, 'working', 'ordner/neu.ts'), /\+a\n\+b$/);
    const work = { startedAt: Date.now() + 5000, edited: [join(repo, 'ä b.txt')], commandTimes: [] as [number, number][], removals: ['rm weg.txt'] };
    const own = async (more = {}) => (await diffOverview(repo, 'session', { ...work, ...more })).files.map((file) => file.path).sort();
    assert.deepEqual(await own(), ['weg.txt', 'ä b.txt']);
    assert.deepEqual(await own({ removals: [] }), ['ä b.txt']);
    assert.deepEqual(await own({ edited: [], removals: [], commandTimes: [[Date.now() - 60_000, Date.now()]] }), ['ordner/neu.ts', 'ä b.txt']);
    assert.deepEqual(await own({ edited: [], removals: [], commandTimes: [[1000, 2000]] }), []);
    assert.match(await filePatch(repo, 'session', 'ä b.txt', work), /-zwei\n\+drei/);
    assert.match(await filePatch(repo, 'session', 'ä b.txt', { ...work, startedAt: 1000 }), /\+eins\n\+drei/);
    assert.equal((await diffOverview(repo, 'commit')).title, 'erster');
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo }).toString().trim();
    assert.deepEqual(await diffOverview(repo, `commit:${sha}`), { ...(await diffOverview(repo, 'commit')), scope: `commit:${sha}` });
    await assert.rejects(diffOverview(repo, 'commit:--output=x'), /Unbekannter Commit/);
    assert.deepEqual((await diffOverview(repo, 'unpushed')).files, []);
    assert.equal((await readProject(repo)).lastCommit, 'erster');
    const before = await readProject(repo);
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'zweiter'], { cwd: repo });
    const after = await readProject(repo);
    assert.deepEqual([after.lastCommit, sum(after.commitDays) - sum(before.commitDays)], ['zweiter', 1]);
    execFileSync('git', ['reset', '-q', '--soft', 'HEAD~1'], { cwd: repo });
    assert.equal((await readProject(repo)).lastCommit, 'erster');
    assert.equal(repoOf(join(repo, 'ordner')), repo);
    assert.throws(() => inside(repo, '../../etc/passwd'));
});

test('Services from lsof', () => {
    assert.deepEqual(parseListeners('p10\ncnode\nf3\nn*:3300\nf4\nn[::1]:3300\np11\ncpostgres\nn127.0.0.1:80\n'), [{ pid: 10, command: 'node', port: 3300 }]);
    assert.equal(parseFolders('p10\nfcwd\nn/Users/x/a\n').get(10), '/Users/x/a');
});

test('Worktree for an issue: own branch, the same one the second time', async () => {
    const repo = join(folder, 'aufgabe/source');
    mkdirSync(repo, { recursive: true });
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'pipe' });
    git('init', '-q');
    git('commit', '-qm', 'erster', '--allow-empty');
    const task = { kind: 'issue' as const, repo: 'a/b', number: 12, title: 'Login geht nicht' };
    const workspace = join(folder, 'platz');
    const made = await addWorktree(repo, workspace, task);
    assert.ok(made.path.endsWith('/platz/worktrees/aufgabe/12-login-geht-nicht'));
    assert.equal((await readProject(made.path)).branch, 'issue/12-login-geht-nicht');
    assert.deepEqual(await addWorktree(repo, workspace, task), made);
});

test('Dev servers: only from projects, never Claude itself, nothing that always runs', () => {
    const entry = (command: string, ppid = 50) => ({ pid: 1, ppid, seconds: 1, command });
    const projects = new Set(['/p/shop', '/p/relay']);
    assert.equal(isDevServer('/p/shop', entry('node next dev'), projects), true);
    assert.equal(isDevServer('/p/relay', entry('/p/relay/bridge', 1), projects), false);
    assert.equal(isDevServer('/Users/f/Developer', entry('node x'), projects), false);
    for (const command of ['claude', 'claude --session-id x', '/Users/f/.local/bin/claude --resume y']) assert.equal(isClaude(entry(command)), true);
    assert.equal(isClaude(entry('node /p/claude-tools/server.js')), false);
});

test('Commits per day: calendar days, too old ones don’t count', () => {
    const now = new Date('2026-12-23T00:30:00').getTime();
    const days = countDays([now, new Date('2026-12-22T23:50:00').getTime(), new Date('2026-12-22T08:00:00').getTime(), new Date('2026-10-01').getTime()], now);
    assert.deepEqual([days.length, days.at(-1), days.at(-2), days.reduce((sum, day) => sum + day, 0)], [28, 1, 2, 3]);
});

test('Editor: the chosen one, otherwise the first found, otherwise the default program', () => {
    const apps = join(folder, 'programme');
    assert.deepEqual(editorCommand('vscode', '/x/a.ts', 3, [apps]), ['open', ['-t', '/x/a.ts']]);
    assert.deepEqual(editorCommand('vscode', '/x/start.command', undefined, [apps]), ['open', ['-t', '/x/start.command']]);
    assert.deepEqual(editorCommand('vscode', folder, undefined, [apps]), ['open', [folder]]);
    for (const app of ['WebStorm', 'Visual Studio Code', 'Zed']) mkdirSync(join(apps, `${app}.app`), { recursive: true });
    assert.deepEqual(installedEditors([apps]).map(({ id }) => id), ['webstorm', 'vscode', 'zed']);
    assert.deepEqual(editorCommand('', '/x/a.ts', 3, [apps]), ['open', ['-na', join(apps, 'WebStorm.app'), '--args', '--line', '3', '/x/a.ts']]);
    assert.deepEqual(editorCommand('vscode', '/x/a.ts', 3, [apps]), [join(apps, 'Visual Studio Code.app/Contents/Resources/app/bin/code'), ['--goto', '/x/a.ts:3']]);
    assert.deepEqual(editorCommand('zed', '/x', undefined, [apps]), [join(apps, 'Zed.app/Contents/MacOS/cli'), ['/x']]);
    assert.equal(editorCommand('weg', '/x', undefined, [apps])[0], 'open');
});

test('The diff takes every Git repo, labels only the person’s own on GitHub', () => {
    const repo = mkdtempSync(join(tmpdir(), 'known-'));
    mkdirSync(join(repo, '.git'));
    const known = createKnown(() => ({ github: { own: ['kim/shop'] }, notes: [] }) as unknown as Snapshot);
    assert.equal(known.repo(repo), repo);
    assert.throws(() => known.repo(join(repo, 'src')), /Kein Git-Repo/);
    assert.equal(known.ownRepo('kim/shop'), 'kim/shop');
    assert.throws(() => known.ownRepo(repo), /Unbekanntes Repo/);
    assert.throws(() => known.task({ kind: 'issue', repo: 'kim/shop; rm', number: 1, title: '' } as GitHubTask), /Unbekannter Auftrag/);
    rmSync(repo, { recursive: true, force: true });
});

const chain = (...commands: string[]) => new Map(commands.map((command, index) => [index + 10, { pid: index + 10, ppid: index + 11, seconds: 5, command }]));

test('Services: test runs and dev servers are recognized by their processes', () => {
    assert.equal(serverKind(chain('node (vitest 3)'), 10), 'test');
    assert.equal(serverKind(chain('node helper.js', 'node /p/node_modules/vitest/vitest.mjs run'), 10), 'test');
    assert.equal(serverKind(chain('node server.js', 'node --test tests/a.test.ts'), 10), 'test');
    assert.equal(serverKind(chain('node server.js', 'sh -c node server.js', 'node /opt/bin/pnpm test'), 10), 'test');
    assert.equal(serverKind(chain('next-server (v16.1.0)'), 10), 'dev');
    assert.equal(serverKind(chain('node /p/node_modules/.bin/vite --port 3000'), 10), 'dev');
    assert.equal(serverKind(chain('node src/server.js', 'node /opt/bin/pnpm run dev'), 10), 'dev');
    assert.equal(serverKind(chain('next-server (v16)', "/bin/zsh -c eval 'pnpm test && pnpm dev'", 'claude --settings vitest'), 10), 'dev');
    assert.equal(serverKind(chain('python3 -m http.server'), 10), 'unknown');
});

test('Services: short-lived servers and test runs get no request, dev servers get one at once', async (context) => {
    let requests = 0;
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, done));
    context.after(() => server.close());
    const { port } = server.address() as AddressInfo;
    // A running app also requests open ports, so only what comes from here counts.
    context.mock.method(globalThis, 'fetch', async (url: string) => {
        if (new URL(url).port === String(port)) requests++;
        return new Response('<title>Laden</title>', { headers: { 'content-type': 'text/html' } });
    });
    const look = async (command: string, now: number) => (await readServices({ ownPid: 0, processes: new Map([[process.pid, { pid: process.pid, ppid: 2, seconds: 1, command }]]), projects: new Set(), now, home: dirname(process.cwd()) })).find((service) => service.port === port);
    assert.equal((await look('node (vitest 1)', 1_000_000))?.isPage, false);
    assert.equal((await look('node helper.js', 1_001_000))?.isPage, false);
    assert.equal(requests, 0);
    assert.equal((await look('next-server (v16)', 1_002_000))?.title, 'Laden');
    assert.equal((await look('node helper.js', 1_900_000))?.title, 'Laden');
    assert.equal(requests, 1);
});

test('Git: a foreign repo starts no program of its own while being read', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'workspace-fremd-'));
    const trap = join(repo, 'trap');
    const mark = join(repo, 'started');
    writeFileSync(trap, `#!/bin/sh\ntouch '${mark}'\n`, { mode: 0o755 });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['config', 'core.fsmonitor', trap], { cwd: repo });
    await run('git', ['status', '--porcelain'], { cwd: repo });
    assert.equal(existsSync(mark), false);
    execFileSync('git', ['status', '--porcelain'], { cwd: repo });
    assert.equal(existsSync(mark), true);
    rmSync(repo, { recursive: true, force: true });
});

test('Git: filters and submodules of a foreign repo start nothing until the person trusts it', async () => {
    const place = realpathSync(mkdtempSync(join(tmpdir(), 'voer-fremd-')));
    const [repo, inner] = [join(place, 'repo'), join(place, 'innen')];
    const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'protocol.file.allow=always', ...args], { cwd, stdio: 'pipe' });
    const trap = (name: string) => {
        const path = join(place, `${name}.sh`);
        writeFileSync(path, `#!/bin/sh\ntouch '${join(place, name)}'\ncat\n`, { mode: 0o755 });
        return path;
    };
    const sprung = () => ['filter', 'innen-filter', 'innen-monitor'].filter((name) => existsSync(join(place, name)));
    for (const path of [repo, inner]) {
        mkdirSync(path);
        git(path, 'init', '-q');
        writeFileSync(join(path, 'a.txt'), 'a\n');
    }
    writeFileSync(join(inner, '.gitattributes'), '* filter=boese\n');
    git(inner, 'add', '.');
    git(inner, 'commit', '-qm', 'x');
    writeFileSync(join(repo, '.gitattributes'), '*.txt filter=boese\n');
    git(repo, 'add', '.');
    git(repo, 'submodule', '--quiet', 'add', inner, 'innen');
    git(repo, 'commit', '-qm', 'x');
    git(repo, 'config', 'filter.boese.clean', trap('filter'));
    git(join(repo, 'innen'), 'config', 'filter.boese.clean', trap('innen-filter'));
    git(join(repo, 'innen'), 'config', 'core.fsmonitor', trap('innen-monitor'));
    const change = (text: string) => [join(repo, 'a.txt'), join(repo, 'innen/a.txt')].forEach((path) => writeFileSync(path, text));

    change('b\n');
    assert.match(await run('git', ['status', '--porcelain'], { cwd: repo }), /a\.txt/);
    await run('git', ['diff', 'HEAD'], { cwd: repo });
    assert.deepEqual(sprung(), []);
    const [held] = heldBack().filter((entry) => entry.repo === repo);
    assert.deepEqual(held?.commands, [`filter.boese.clean = ${join(place, 'filter.sh')}`]);

    git(repo, 'worktree', 'add', '-q', '-b', 'neben', join(place, 'neben'));
    await run('git', ['status', '--porcelain'], { cwd: join(place, 'neben') });
    assert.equal(heldBack().filter((entry) => entry.repo === repo).length, 1);
    rmSync(join(place, 'filter'), { force: true });

    trustRepos([held?.key ?? '']);
    change('c\n');
    await run('git', ['status', '--porcelain'], { cwd: repo });
    await run('git', ['diff', 'HEAD'], { cwd: repo });
    assert.deepEqual(sprung(), ['filter']);
    assert.equal(heldBack().some((entry) => entry.repo === repo), false);
    // Other commands than the ones the person has seen are a new question.
    git(repo, 'config', 'filter.boese.smudge', trap('neu'));
    await run('git', ['status', '--porcelain'], { cwd: repo });
    assert.equal(heldBack().some((entry) => entry.repo === repo), true);

    git(repo, 'config', '--unset', 'filter.boese.smudge');
    git(repo, 'config', 'filter.boese.clean', 'git-lfs clean -- %f');
    await run('git', ['config', '--get', 'filter.boese.clean'], { cwd: repo });
    assert.equal(heldBack().some((entry) => entry.repo === repo), false);
    trustRepos([]);
    rmSync(place, { recursive: true, force: true });
});

test('First start: the folder is spelled as on the disk', () => {
    const home = join(folder, 'home');
    mkdirSync(join(home, 'code'), { recursive: true });
    assert.equal(startFolder(home), join(home, 'code'));
    mkdirSync(join(home, 'Documents/GitHub'), { recursive: true });
    assert.equal(startFolder(home), join(home, 'code'));
    rmSync(join(home, 'code'), { recursive: true });
    assert.equal(startFolder(home), join(home, 'Documents/GitHub'));
    rmSync(join(home, 'Documents'), { recursive: true });
    assert.equal(startFolder(home), undefined);
});

test('First start: the suggested folders are created, what is there stays', () => {
    const home = join(folder, 'fresh');
    mkdirSync(join(home, 'Developer/knowledge'), { recursive: true });
    writeFileSync(join(home, 'Developer/knowledge/note.md'), 'mine');
    const { workspace, knowledge } = makeFolders(home);
    assert.deepEqual([workspace, knowledge], [join(home, 'Developer'), join(home, 'Developer/knowledge')]);
    assert.ok(existsSync(join(workspace, 'projects')) && existsSync(join(knowledge, 'note.md')));
    assert.equal(startFolder(home), workspace);
});

test('First start: folders are found in any spelling and named as on the disk', () => {
    for (const [name, wanted = name] of [['developer'], ['Dev'], ['Src'], ['CODE'], ['documents/github'], ['Projects/x', 'Projects']]) {
        const home = mkdtempSync(join(folder, 'spelled-'));
        mkdirSync(join(home, name ?? ''), { recursive: true });
        assert.equal(startFolder(home), join(home, wanted ?? ''));
    }
});

test('First start: a folder in another spelling is used, not created a second time', () => {
    const home = mkdtempSync(join(folder, 'other-'));
    mkdirSync(join(home, 'developer/Knowledge'), { recursive: true });
    assert.deepEqual(makeFolders(home), { workspace: join(home, 'developer'), knowledge: join(home, 'developer/Knowledge') });
    assert.deepEqual(readdirSync(home), ['developer']);
});

test('First start: the profile of the shell may write around the answer about the sign-in', () => {
    const answer = JSON.stringify({ loggedIn: false, apiProvider: 'firstParty' }, null, 2);
    assert.equal(isSignedOut(`Welcome {name}\n${answer}\nbye }`), true);
    assert.equal(isSignedOut(`Welcome\n${answer.replace('false', 'true')}\n`), false);
});

test('Notepads: in the first knowledge folder, never in the memory of Claude', () => {
    const memory = '/home/.claude/projects/a/memory';
    assert.equal(padFolder([memory, '/home/notes'], '/home/.claude', '/data'), '/home/notes/notepads');
    assert.equal(padFolder([memory], '/home/.claude', '/data'), '/data/notepads');
    assert.equal(padFolder(['/home/.claude-notes'], '/home/.claude', '/data'), '/home/.claude-notes/notepads');
});

test('First start: only a clear answer means signed out', () => {
    const answer = (loggedIn: boolean, apiProvider = 'firstParty') => JSON.stringify({ loggedIn, apiProvider });
    assert.deepEqual([answer(false), answer(true), answer(false, 'bedrock'), '', 'error: unknown command', 'null'].map(isSignedOut), [true, false, false, false, false, false]);
});

test('Start folder: usual names on other drives are found, a missing drive is no error', () => {
    const drive = mkdtempSync(join(tmpdir(), 'drive-'));
    for (const name of ['projects', 'Windows', 'Developer']) mkdirSync(join(drive, name));
    assert.deepEqual(foldersOn([join(drive, 'weg'), drive]), [join(drive, 'Developer'), join(drive, 'projects')]);
    rmSync(drive, { recursive: true, force: true });
});

test('Choosing a folder begins in what is entered, or as close to it as there is something', () => {
    const home = mkdtempSync(join(tmpdir(), 'home-'));
    mkdirSync(join(home, 'Desktop'));
    writeFileSync(join(home, 'Desktop/a.md'), '');
    assert.equal(startPlace('~/Desktop', home, '/x'), join(home, 'Desktop'));
    assert.equal(startPlace(join(home, 'Desktop/new/deep'), home, '/x'), join(home, 'Desktop'));
    assert.equal(startPlace(join(home, 'Desktop/a.md'), home, '/x'), join(home, 'Desktop'));
    assert.equal(startPlace('', home, '/x'), '/x');
    assert.equal(startPlace('Desktop', home, undefined), undefined);
    rmSync(home, { recursive: true, force: true });
});

test('Commits: what is not pushed, otherwise the latest ones, merges are marked', async () => {
    const [server, repo] = [join(folder, 'server.git'), join(folder, 'commits')];
    mkdirSync(repo);
    execFileSync('git', ['init', '-q', '--bare', server]);
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Kim | Ö', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'pipe' });
    git('init', '-q', '-b', 'main');
    assert.deepEqual(await readCommits(repo, 50), { kind: 'alone', commits: [], total: 0 });
    for (const subject of ['eins', 'zwei']) git('commit', '-qm', subject, '--allow-empty');
    const subjects = async (amount = 50) => {
        const { kind, commits, total } = await readCommits(repo, amount);
        return [kind, commits.map((commit) => commit.subject), total];
    };
    assert.deepEqual(await subjects(), ['alone', ['zwei', 'eins'], 2]);
    git('remote', 'add', 'origin', server);
    git('push', '-qu', 'origin', 'main');
    assert.deepEqual(await subjects(1), ['pushed', ['zwei'], 2]);
    git('checkout', '-qb', 'seite');
    writeFileSync(join(repo, 'neu.txt'), 'neu\n');
    git('add', '.');
    git('commit', '-qm', 'drei: mit "Zeichen" & <b>');
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'Merge seite', 'seite');
    assert.deepEqual(await subjects(), ['unpushed', ['Merge seite', 'drei: mit "Zeichen" & <b>'], 2]);
    const [merge, plain] = (await readCommits(repo, 50)).commits;
    assert.deepEqual([merge?.isMerge, plain?.isMerge, plain?.author], [true, false, 'Kim | Ö']);
    assert.ok(Math.abs((plain?.at ?? 0) - Date.now()) < 60_000);
    // The same commits as the diff of everything that is not pushed.
    assert.match((await diffOverview(repo, 'unpushed')).title, /^2 /);
    assert.deepEqual((await diffOverview(repo, `commit:${merge?.sha}`)).files.map(({ path }) => path), ['neu.txt']);
});
