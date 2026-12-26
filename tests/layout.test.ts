import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { addMoves, applyMoves, currentPath, knownMoves } from '../src/main/app/moves.ts';
import { readAppInfo } from '../src/main/app/bundle.ts';
import { projectSettings } from '../src/main/claude/workplace.ts';
import { heldBack, trustRepos } from '../src/main/lib/git-guard.ts';
import { run } from '../src/main/lib/run.ts';
import { projectName } from '../src/main/projects/git.ts';
import { findRepositories } from '../src/main/projects/projects.ts';
import { createWorktree, worktreeFolder } from '../src/main/projects/worktrees.ts';
import { movedText, movedThrough } from '../src/shared/moves.ts';
import { areaOf } from '../src/shared/preview-area.ts';

let folder = '';
before(() => (folder = realpathSync(mkdtempSync(join(tmpdir(), 'layout-')))));
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' }).toString();
const put = (path: string, text: string) => (mkdirSync(dirname(path), { recursive: true }), writeFileSync(path, text));
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

function repo(path: string, branch = 'main'): string {
    mkdirSync(path, { recursive: true });
    git(path, 'init', '-q', '-b', branch);
    git(path, 'commit', '-q', '--allow-empty', '-m', 'first');
    return path;
}

test('Layout: the main folder is recognized, whatever it is called and whatever is checked out', () => {
    const at = (path: string) => join(folder, 'names/projects', path);
    const next = repo(at('studio/shop/next'), 'next');
    git(next, 'checkout', '-q', '-b', 'session/today');
    assert.deepEqual(projectName(next), { name: 'shop', group: 'studio' });
    // The main branch was renamed, the folder was not.
    git(next, 'branch', '-q', '-m', 'next', 'main');
    assert.deepEqual(projectName(next), { name: 'shop', group: 'studio' });
    assert.deepEqual(projectName(repo(at('studio/blog/source'))), { name: 'blog', group: 'studio' });
    assert.deepEqual(projectName(repo(at('studio/old/source/app'))), { name: 'old app', group: 'studio' });
    assert.deepEqual(projectName(repo(at('solo/main'))), { name: 'solo', group: '' });
    assert.deepEqual(projectName(repo(at('labs/game'))), { name: 'game', group: 'labs' });
    assert.deepEqual(projectName(repo(at('labs/notes/tests/list'), 'feature')), { name: 'notes tests list', group: 'labs' });
    assert.deepEqual(projectName(repo(join(folder, 'elsewhere/shop'))), { name: 'shop', group: '' });
});

test('Layout: several repos in one project stay apart, their worktrees too', async () => {
    const workspace = join(folder, 'several');
    const [ios, web] = ['ios', 'web'].map((name) => repo(join(workspace, 'projects/chio/world', name))) as [string, string];
    assert.deepEqual([ios, web].map((path) => projectName(path).name), ['world ios', 'world web']);
    const [one, two] = await Promise.all([ios, web].map((path) => createWorktree(path, workspace, { name: 'a', branch: 'a' })));
    assert.deepEqual([one?.path, two?.path], ['ios', 'web'].map((name) => join(workspace, 'projects/chio/world/worktrees', name, 'a')));
    assert.equal(projectName(one?.path ?? '').name, 'world ios › a');
});

test('Layout: new worktrees go next to the main folder, old ones are found and may be written to', async () => {
    const workspace = repo(join(folder, 'beside'));
    const main = repo(join(workspace, 'projects/studio/shop/main'));
    const old = join(workspace, 'worktrees/shop/old');
    git(main, 'worktree', 'add', '-q', '-b', 'old', old);
    const { path } = await createWorktree(main, workspace, { name: 'cart', branch: 'cart' });
    assert.equal(path, join(workspace, 'projects/studio/shop/worktrees/cart'));
    assert.deepEqual(projectName(path), { name: 'shop › cart', group: 'studio' });
    assert.equal(worktreeFolder(path, workspace), dirname(path));
    assert.match(readFileSync(join(workspace, '.git/info/exclude'), 'utf8'), /^\/projects\/studio\/shop\/worktrees\/$/m);
    assert.deepEqual(findRepositories([workspace], []).filter((entry) => /\/(old|cart)$/.test(entry)).sort(), [path, old].sort());

    // A repo from an archive could claim any folder as its worktree.
    const foreign = join(folder, 'private');
    mkdirSync(foreign);
    put(join(main, '.git/worktrees/trap/gitdir'), `${foreign}/.git\n`);
    const settings = { workspace, knowledgeRoots: [], dayFolder: '', staysInProject: true };
    const { permissions } = projectSettings(main, settings, { claude: join(folder, 'claude'), data: '', scratch: '/scratch' }) as { permissions: { additionalDirectories: string[] } };
    assert.deepEqual(permissions.additionalDirectories.slice(-2), [dirname(path), old]);
    assert.equal(permissions.additionalDirectories.includes(foreign), false);

    const before = repo(join(workspace, 'projects/studio/blog/source'));
    assert.equal(worktreeFolder(before, workspace), join(workspace, 'worktrees/blog'));
});

test('Moves: whole paths only, the longest first, never twice', () => {
    const moves = [{ from: '/d/shop', to: '/d/laden' }, { from: '/d/shop/source', to: '/d/shop/main' }, { from: '/d/laden', to: '/d/x' }];
    assert.equal(movedText('/d/shop /d/shop/source/a.ts "/d/shop"', moves), '/d/laden /d/shop/main/a.ts "/d/laden"');
    for (const other of ['/d/shop-old', '/d/shop.bak', '/d/shop2', '/e/d/shop', '/d/shopé']) assert.equal(movedText(other, moves), other);
    assert.equal(movedText('see /d/shop. file:///d/shop', moves), 'see /d/laden. file:///d/laden');
    const there = [{ from: '/a', to: '/b' }];
    assert.equal(movedThrough('/a/x', [there, [{ from: '/b', to: '/a' }]]), '/a/x');
});

test('Moves: everything the app remembers follows the folder, once', async () => {
    const data = join(folder, 'data');
    const [from, to] = [join(folder, 'moved/projects/studio/shop/source'), join(folder, 'moved/projects/studio/shop/main')];
    repo(from);
    git(from, 'config', 'filter.own.clean', 'cat');
    await run('git', ['status', '--porcelain'], { cwd: from });
    const key = heldBack().find((entry) => entry.repo === from)?.key ?? '';
    assert.notEqual(key, '');

    put(join(data, 'settings.json'), JSON.stringify({ workspace: folder, knowledgeRoots: [`${from}/docs`], projectColors: { [from]: 'red', [`${from}-old`]: 'blue' }, trustedRepos: [key] }));
    put(join(data, 'terminals.json'), JSON.stringify([{ cwd: from, project: from }]));
    put(join(data, 'approvals.json'), JSON.stringify([{ project: from, check: `Open ${from}/README.md.` }]));
    put(join(data, 'watches.json'), JSON.stringify({ own: [{ place: from }] }));
    put(join(data, 'secrets.json'), JSON.stringify({ a: from }));
    put(join(data, 'broken.json'), '{');
    put(join(data, 'Partitions', areaOf(from).slice(8), 'Cookies'), 'signed in');

    renameSync(from, to);
    addMoves(data, [{ from, to }]);
    applyMoves(data, homedir());
    const settings = json(join(data, 'settings.json'));
    assert.deepEqual(settings.projectColors, { [to]: 'red', [`${from}-old`]: 'blue' });
    assert.deepEqual(settings.knowledgeRoots, [`${to}/docs`]);
    assert.deepEqual(json(join(data, 'terminals.json')), [{ cwd: to, project: to }]);
    assert.deepEqual(json(join(data, 'approvals.json')), [{ project: to, check: `Open ${to}/README.md.` }]);
    assert.deepEqual(json(join(data, 'watches.json')), { own: [{ place: to }] });
    assert.deepEqual(json(join(data, 'secrets.json')), { a: from });
    assert.equal(readFileSync(join(data, 'Partitions', areaOf(to).slice(8), 'Cookies'), 'utf8'), 'signed in');
    trustRepos(settings.trustedRepos);
    await run('git', ['status', '--porcelain'], { cwd: to });
    assert.equal(heldBack().some((entry) => entry.repo === to), false);
    trustRepos([]);

    assert.equal(currentPath(`${from}/src`), `${to}/src`);
    assert.equal(json(join(data, 'moves.json')).applied, 1);
    // What is written afterwards is not touched again.
    put(join(data, 'terminals.json'), JSON.stringify([{ cwd: from }]));
    applyMoves(data, homedir());
    assert.deepEqual(json(join(data, 'terminals.json')), [{ cwd: from }]);

    addMoves(data, [{ from: to, to: from }]);
    applyMoves(data, homedir());
    assert.deepEqual(json(join(data, 'settings.json')).projectColors[from], 'red');
    assert.equal(currentPath(from), from);
    assert.equal(knownMoves().length, 2);
});

test('Moves: paths with ~ follow too, and the built app finds its source folder again', () => {
    const [data, home] = [join(folder, 'tilde'), join(folder, 'home')];
    put(join(data, 'settings.json'), JSON.stringify({ dayFolder: '~/dev/a/docs', mailCommand: 'sh ~/dev/a/mail.sh' }));
    const app = join(folder, 'built');
    put(join(app, 'package.json'), JSON.stringify({ source: join(home, 'dev/a') }));
    put(join(home, 'dev/b/scripts/make-app.mjs'), '');
    addMoves(data, [{ from: join(home, 'dev/a'), to: join(home, 'dev/b') }]);
    applyMoves(data, home);
    assert.deepEqual(json(join(data, 'settings.json')), { dayFolder: '~/dev/b/docs', mailCommand: 'sh ~/dev/b/mail.sh' });
    assert.equal(readAppInfo('/x/Voer.app/Contents/MacOS/Voer', app, currentPath).source, join(home, 'dev/b'));
    assert.equal(existsSync(join(data, 'moves.json')), true);
    // The other tests of this process must not see these moves.
    applyMoves(join(folder, 'nothing'), home);
});
