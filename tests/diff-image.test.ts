import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { diffOverview, diffPicture } from '../src/main/projects/git.ts';
import type { DiffScope } from '../src/shared/types.ts';

const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'voer-images-')));
after(() => rmSync(root, { recursive: true, force: true }));

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const png = (text: string) => Buffer.concat([PNG, Buffer.from([0, 1, 2]), Buffer.from(text)]);
let count = 0;
function repo() {
    const folder = join(root, `${++count}`);
    mkdirSync(folder);
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const put = (path: string, data: Buffer | string) => {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), data);
    };
    const commit = (name: string) => {
        git('add', '-A');
        git('commit', '-qm', name);
        return git('rev-parse', 'HEAD');
    };
    git('init', '-q', '-b', 'main');
    const see = async (scope: DiffScope, path: string, side: 'before' | 'after') => {
        const found = await diffPicture(folder, scope, path, side);
        return found === undefined ? 'nothing' : 'reason' in found ? found.reason : `${found.type} ${found.data.subarray(11).toString()}`;
    };
    return { folder, git, put, commit, see };
}

test('Every comparison takes the picture from its own version, not from the folder', async () => {
    const { put, commit, see, git } = repo();
    put('a.png', png('one'));
    const first = commit('first');
    git('update-ref', 'refs/remotes/origin/main', first);
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    put('a.png', png('two'));
    const second = commit('second');
    put('a.png', png('three'));
    commit('third');
    put('a.png', png('four'));
    const both = async (scope: DiffScope) => [await see(scope, 'a.png', 'before'), await see(scope, 'a.png', 'after')].map((entry) => entry.replace('image/png ', ''));
    assert.deepEqual(await both('working'), ['three', 'four']);
    assert.deepEqual(await both('commit'), ['two', 'three']);
    assert.deepEqual(await both(`commit:${second}`), ['one', 'two']);
    assert.deepEqual(await both('unpushed'), ['one', 'three']);
    assert.deepEqual(await both(`commit:${first}`), ['nothing', 'one']);
});

test('New, deleted and changed once more', async () => {
    const { folder, put, commit, see } = repo();
    put('old.png', png('old'));
    put('b.png', png('one'));
    commit('first');
    rmSync(join(folder, 'old.png'));
    put('new.png', png('new'));
    put('b.png', png('two'));
    assert.deepEqual([await see('working', 'old.png', 'before'), await see('working', 'old.png', 'after')], ['image/png old', 'nothing']);
    assert.deepEqual([await see('working', 'new.png', 'before'), await see('working', 'new.png', 'after')], ['nothing', 'image/png new']);
    const markOf = async () => (await diffOverview(folder, 'working')).files.find(({ path }) => path === 'b.png')?.mark;
    const before = await markOf();
    put('b.png', png('again'));
    assert.ok(before);
    assert.notEqual(await markOf(), before);
});

test('Only moved stands there once, in the folder and in a commit', async () => {
    const { folder, put, commit } = repo();
    put('a.png', png('same'));
    put('b.png', png('other'));
    put('a.txt', 'text');
    commit('first');
    mkdirSync(join(folder, 'icons'));
    for (const name of ['a.png', 'b.png', 'a.txt']) renameSync(join(folder, name), join(folder, 'icons', name));
    put('icons/b.png', png('changed'));
    const list = async (scope: DiffScope) => (await diffOverview(folder, scope)).files.map(({ path, status, movedFrom }) => [path, status, movedFrom ?? '']);
    assert.deepEqual(await list('working'), [['a.txt', 'deleted', ''], ['b.png', 'deleted', ''], ['icons/a.png', 'renamed', 'a.png'], ['icons/a.txt', 'untracked', ''], ['icons/b.png', 'untracked', '']]);
    commit('moved');
    assert.deepEqual((await list('commit')).filter(([path]) => path?.includes('a.png')), [['icons/a.png', 'renamed', 'a.png']]);
});

test('What a picture is, the content says; everything else keeps the note', async () => {
    const { put, commit, see } = repo();
    put('first', '');
    commit('first');
    const files: [string, Buffer | string, string][] = [
        ['a.jpg', Buffer.from('ffd8ffe000104a46494600', 'hex'), 'image/jpeg '],
        ['a.gif', 'GIF89a     ', 'image/gif '],
        ['a.webp', 'RIFF1234WEBP', 'image/webp P'],
        ['a.avif', Buffer.from('\0\0\0\x20ftypavif', 'latin1'), 'image/avif f'],
        ['a.ico', Buffer.from('00000100010010100000', 'hex'), 'image/x-icon '],
        ['a.svg', '<?xml version="1.0"?>\n<svg xmlns="x"/>', 'image/svg+xml'],
        ['fake.png', '<script>alert(1)</script>', 'other'],
        ['fake.svg', 'no picture', 'other'],
        ['a.txt', png(''), 'other'],
    ];
    for (const [path, data, wanted] of files) {
        put(path, data);
        assert.ok((await see('working', path, 'after')).startsWith(wanted), path);
    }
});

test('Too large, links and paths out of the repo', async () => {
    const { folder, put, commit, see } = repo();
    put('first', '');
    commit('first');
    put('large.png', Buffer.concat([PNG, Buffer.alloc(21 * 1024 * 1024)]));
    assert.equal(await see('working', 'large.png', 'after'), 'large');
    writeFileSync(join(root, 'secret.png'), png('secret'));
    symlinkSync(join(root, 'secret.png'), join(folder, 'link.png'));
    symlinkSync(root, join(folder, 'out'));
    assert.equal(await see('working', 'link.png', 'after'), 'nothing');
    assert.equal(await see('working', 'out/secret.png', 'after'), 'nothing');
    await assert.rejects(see('working', '../secret.png', 'after'));
    commit('link');
    assert.equal(await see('commit', 'link.png', 'after'), 'other');
});

test('Git LFS: the picture if it was fetched, otherwise said plainly', async () => {
    const { folder, put, commit, see } = repo();
    const oid = 'ab'.repeat(32);
    put('a.png', `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 1234\n`);
    commit('pointer');
    assert.equal(await see('commit', 'a.png', 'after'), 'lfs');
    const stored = join(folder, '.git/lfs/objects', oid.slice(0, 2), oid.slice(2, 4), oid);
    mkdirSync(dirname(stored), { recursive: true });
    writeFileSync(stored, png('real'));
    assert.equal(await see('commit', 'a.png', 'after'), 'image/png real');
});

test('A file in the place of a folder with pictures does not take the diff down', async () => {
    const { folder, put, commit, see } = repo();
    put('icons/a.png', png('one'));
    put('a.txt', 'one');
    commit('first');
    rmSync(join(folder, 'icons'), { recursive: true });
    put('icons', 'now a file');
    put('a.txt', 'two');
    assert.deepEqual((await diffOverview(folder, 'working')).files.map(({ path, status }) => [path, status]), [['a.txt', 'modified'], ['icons', 'untracked'], ['icons/a.png', 'deleted']]);
    assert.deepEqual([await see('working', 'icons/a.png', 'before'), await see('working', 'icons/a.png', 'after')], ['image/png one', 'nothing']);
});

test('Every other version has another mark: amended, committed on top, and staged in between', async () => {
    const { folder, put, commit, git } = repo();
    put('a.png', png('one'));
    const first = commit('first');
    git('update-ref', 'refs/remotes/origin/main', first);
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    const markIn = async (scope: DiffScope) => (await diffOverview(folder, scope)).files.find(({ path }) => path === 'a.png')?.mark ?? '';
    const marks: string[][] = [];
    const note = async () => marks.push([await markIn('unpushed'), await markIn('commit')]);
    put('a.png', png('two'));
    commit('same name');
    await note();
    put('a.png', png('three'));
    git('add', '-A');
    git('commit', '-q', '--amend', '--no-edit');
    await note();
    put('a.png', png('four'));
    commit('same name');
    await note();
    assert.equal(new Set(marks.map(([unpushed]) => unpushed)).size, 3);
    assert.equal(new Set(marks.map(([, last]) => last)).size, 3);
    put('a.png', png('five'));
    git('add', '-A');
    put('a.png', png('six'));
    const before = await markIn('working');
    git('commit', '-qm', 'only what was staged');
    assert.notEqual(await markIn('working'), before);
});

test('Moved with the same content: those with the same name belong together, and nothing is moved from itself', async () => {
    const { folder, put, commit, git } = repo();
    for (const name of ['a', 'b', 'c']) put(`icons/${name}.png`, png('same'));
    put('stays.png', png('stays'));
    commit('first');
    renameSync(join(folder, 'icons'), join(folder, 'img'));
    renameSync(join(folder, 'img/c.png'), join(folder, 'img/z.png'));
    git('rm', '-q', '--cached', 'stays.png');
    const list = async (scope: DiffScope) => (await diffOverview(folder, scope)).files.map(({ path, status, movedFrom }) => [path, status, movedFrom ?? '']);
    const moved = [['img/a.png', 'renamed', 'icons/a.png'], ['img/b.png', 'renamed', 'icons/b.png'], ['img/z.png', 'renamed', 'icons/c.png']];
    assert.deepEqual(await list('working'), [...moved, ['stays.png', 'deleted', ''], ['stays.png', 'untracked', '']]);
    commit('moved');
    assert.deepEqual((await list('commit')).slice(0, 3), moved);
});

test('A whole folder of moved pictures: all are recognized, and the second time nothing is read again', async () => {
    const { folder, put, commit } = repo();
    for (let index = 0; index < 200; index++) put(`icons/${index}.png`, png(`number ${index}`));
    commit('first');
    renameSync(join(folder, 'icons'), join(folder, 'img'));
    const { files } = await diffOverview(folder, 'working');
    assert.equal(files.length, 200);
    assert.ok(files.every(({ status, path, movedFrom }) => status === 'renamed' && movedFrom === path.replace('img', 'icons')));
    const since = performance.now();
    await diffOverview(folder, 'working');
    assert.ok(performance.now() - since < 1500);
});
