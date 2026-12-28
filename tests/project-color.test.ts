Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => undefined } });
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readProject } from '../src/main/projects/git.ts';
import { PROJECT_FILE, readProjectColor, withStoredColor, writeProjectColor } from '../src/main/projects/project-file.ts';
import { mainFolderOf } from '../src/main/projects/projects.ts';
import { createWorktree } from '../src/main/projects/worktrees.ts';
import type { Settings, Snapshot } from '../src/shared/types.ts';
const { chosenColor, projectColor } = await import('../src/renderer/lib/colors.ts');

let folder = '';
before(() => (folder = realpathSync(mkdtempSync(join(tmpdir(), 'color-')))));
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, stdio: 'pipe' }).toString();
const fileOf = (repo: string) => join(repo, PROJECT_FILE);
const put = (repo: string, text: string) => writeFileSync(fileOf(repo), text);
const excluded = (repo: string) => readFileSync(join(repo, '.git/info/exclude'), 'utf8').split('\n').filter((line) => line === '/.voer.json').length;
/** On Windows the rights of a folder do not work this way. */
const hasRights = process.platform !== 'win32' && process.getuid?.() !== 0;

function project(name: string, files: Record<string, string> = {}): string {
    const repo = join(folder, name);
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    for (const [path, text] of Object.entries({ 'a.txt': 'a', ...files })) writeFileSync(join(repo, path), text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', 'first');
    return repo;
}

test('Color of a project: stored beside it, never in Git, and the project itself stays as it is', async () => {
    const repo = project('one');
    assert.equal(readProjectColor(repo), undefined);
    assert.equal(await writeProjectColor(repo, 'violet'), true);
    assert.deepEqual(JSON.parse(readFileSync(fileOf(repo), 'utf8')), { color: 'violet' });
    assert.equal(await writeProjectColor(repo, 'teal'), true);
    assert.equal(readProjectColor(repo), 'teal');
    assert.equal(git(repo, 'status', '--porcelain'), '');
    assert.equal(existsSync(join(repo, '.gitignore')), false);
    assert.equal(excluded(repo), 1);
    assert.deepEqual(readdirSync(repo).sort(), ['.git', '.voer.json', 'a.txt']);
});

test('Color of a project: worktrees have it too, also in Git', async () => {
    const repo = project('two');
    const { path } = await createWorktree(repo, folder, { name: 'beside', branch: 'beside' });
    await writeProjectColor(repo, 'pink');
    assert.equal((await readProject(path)).color, 'pink');
    const old = await readProject(path);
    await writeProjectColor(repo, 'orange');
    assert.equal(withStoredColor(old).color, 'orange');
    assert.equal(mainFolderOf(path), repo);
    const foreign = join(folder, 'foreign');
    mkdirSync(foreign);
    writeFileSync(join(foreign, '.git'), readFileSync(join(path, '.git')));
    assert.equal(mainFolderOf(foreign), undefined);
    await writeProjectColor(repo, 'pink');
    writeFileSync(fileOf(path), '{"color":"red"}');
    assert.equal((await readProject(path)).color, 'pink');
    assert.equal(git(path, 'status', '--porcelain'), '');
});

test('Color of a project: other fields stay, automatic removes only the color and an empty file', async () => {
    const repo = project('three');
    put(repo, '{"later":{"a":1},"color":"red"}');
    await writeProjectColor(repo, 'blue');
    assert.deepEqual(JSON.parse(readFileSync(fileOf(repo), 'utf8')), { later: { a: 1 }, color: 'blue' });
    await writeProjectColor(repo, undefined);
    assert.deepEqual(JSON.parse(readFileSync(fileOf(repo), 'utf8')), { later: { a: 1 } });
    put(repo, '{"color":"blue"}');
    assert.equal(await writeProjectColor(repo, undefined), true);
    assert.equal(existsSync(fileOf(repo)), false);
    assert.equal(await writeProjectColor(repo, undefined), true);
});

test('Color of a project: a broken, huge or unknown file counts as none and is not overwritten', async () => {
    const repo = project('four');
    for (const text of ['{"color":', '[]', '"red"', '', `{"color":"red","x":"${'x'.repeat(70_000)}"}`]) {
        put(repo, text);
        assert.equal(readProjectColor(repo), undefined);
        assert.equal(await writeProjectColor(repo, 'red'), false);
        assert.equal(await writeProjectColor(repo, undefined), false);
        assert.equal(readFileSync(fileOf(repo), 'utf8'), text);
    }
    for (const color of ['"#ff0000"', '"red;background:url(x)"', '3', 'null', '["red"]']) {
        put(repo, `{"color":${color}}`);
        assert.equal(readProjectColor(repo), undefined, color);
    }
    rmSync(fileOf(repo));
    mkdirSync(fileOf(repo));
    assert.equal(readProjectColor(repo), undefined);
    assert.equal(await writeProjectColor(repo, 'red'), false);
});

test('Color of a project: no link is followed, neither for reading nor for writing', { skip: process.platform === 'win32' }, async () => {
    const repo = project('five');
    const outside = join(folder, 'outside.json');
    writeFileSync(outside, '{"color":"red"}');
    symlinkSync(outside, fileOf(repo));
    assert.equal(readProjectColor(repo), undefined);
    assert.equal(await writeProjectColor(repo, 'blue'), false);
    assert.equal(readFileSync(outside, 'utf8'), '{"color":"red"}');
});

test('Color of a project: a file that is in Git on purpose stays there, one that Git would take is not written', async () => {
    const shared = project('six', { '.voer.json': '{"color":"red"}' });
    assert.equal(await writeProjectColor(shared, 'blue'), true);
    assert.equal(readProjectColor(shared), 'blue');
    assert.equal(excluded(shared), 0);
    assert.match(git(shared, 'status', '--porcelain'), /^ M \.voer\.json/);
    assert.equal(await writeProjectColor(shared, undefined), true);
    assert.equal(readFileSync(fileOf(shared), 'utf8'), '{}\n', 'never deleted for everyone');
    const wanted = project('seven', { '.gitignore': '!.voer.json\n' });
    for (const color of ['blue', 'red'] as const) assert.equal(await writeProjectColor(wanted, color), false);
    assert.equal(excluded(wanted), 1);
    assert.equal(existsSync(fileOf(wanted)), false);
});

test('Color of a project: without the right to write it says so and leaves nothing behind', { skip: !hasRights }, async () => {
    const repo = project('eight');
    chmodSync(repo, 0o555);
    try {
        assert.equal(await writeProjectColor(repo, 'blue'), false);
        assert.deepEqual(readdirSync(repo).sort(), ['.git', 'a.txt']);
    } finally {
        chmodSync(repo, 0o755);
    }
});

test('Color of a project: the file counts before the settings, these before automatic, a worktree follows', () => {
    const projects = [{ path: '/a', color: 'violet' }, { path: '/b' }, { path: '/b-2', worktreeOf: '/b' }, { path: '/c', lastCommitAt: 1 }, { path: '/w' }] as unknown as Snapshot['projects'];
    const data = { projects, settings: { workspace: '/w', projectColors: { '/a': 'red', '/b': 'green', '/x': 'nonsense' } } as unknown as Settings };
    assert.deepEqual(['/a', '/b', '/b-2'].map((path) => projectColor(data, path)), ['var(--project-violet)', 'var(--project-green)', 'var(--project-green)']);
    assert.equal(chosenColor(data, '/c'), undefined);
    assert.match(projectColor(data, '/c') ?? '', /^var\(--project-/);
    assert.equal(projectColor(data, '/w'), undefined);
    assert.equal(projectColor(data, '/x'), undefined);
});

test('Color of a project: the list of ignored files is never a way out of the project', { skip: process.platform === 'win32' }, async () => {
    const repo = project('linked');
    const list = join(repo, '.git/info/exclude');
    const foreign = join(folder, 'foreign.txt');
    writeFileSync(foreign, 'mine\n');
    rmSync(list, { force: true });
    symlinkSync(foreign, list);
    assert.equal(await writeProjectColor(repo, 'violet'), false);
    assert.equal(readFileSync(foreign, 'utf8'), 'mine\n');
    assert.equal(existsSync(fileOf(repo)), false);
});
