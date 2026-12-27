import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { addsWorktree, answerToCommand } from '../src/main/claude/worktree-hooks.ts';
import { hooks as worktreeHooks } from '../src/main/platform/mac/claude.ts';
import { parseBranches, parseTips, readBranches } from '../src/main/projects/branches.ts';
import { readProjectDisk } from '../src/main/projects/project-disk.ts';
import { readProject } from '../src/main/projects/git.ts';
import { addDayWorktree, createWorktree, localFiles, removeWorktree, whyKeep, worktreeFolder } from '../src/main/projects/worktrees.ts';

let folder = '';
before(() => (folder = realpathSync(mkdtempSync(join(tmpdir(), 'worktrees-')))));
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd, stdio: 'pipe' }).toString();
const put = (path: string, text: string) => (mkdirSync(join(path, '..'), { recursive: true }), writeFileSync(path, text));

function shop(workspace: string, place = 'projects/kunden/shop/source'): string {
    const repo = join(workspace, place);
    mkdirSync(repo, { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    put(join(repo, '.gitignore'), '.env*\nnode_modules\nsecrets/\n');
    put(join(repo, 'src/a.ts'), 'a');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', 'erster');
    put(join(repo, '.env'), 'A=1');
    put(join(repo, 'apps/web/.env.local'), 'B=2');
    put(join(repo, 'node_modules/paket/.env'), 'fremd');
    put(join(repo, 'secrets/key.json'), '{}');
    return repo;
}

test('New worktree: fixed place, its own .env, the start folder does not show it as a new file', async () => {
    const workspace = join(folder, 'eins');
    const repo = shop(workspace);
    git(workspace, 'init', '-q');
    symlinkSync('/etc/hosts', join(repo, '.env.fremd'));
    const { path, branch } = await createWorktree(repo, workspace, { name: 'warenkorb', branch: 'warenkorb' });
    assert.equal(path, join(workspace, 'worktrees/shop/warenkorb'));
    assert.equal(readFileSync(join(path, '.env'), 'utf8'), 'A=1');
    assert.equal(readFileSync(join(path, 'apps/web/.env.local'), 'utf8'), 'B=2');
    for (const missing of ['node_modules', 'secrets', '.env.fremd']) assert.equal(existsSync(join(path, missing)), false, missing);
    assert.doesNotMatch(git(workspace, 'status', '--porcelain'), /worktrees/);
    assert.deepEqual(await createWorktree(path, workspace, { name: 'egal', branch }), { path, branch });
    const [one, two] = [await addDayWorktree(repo, workspace), await addDayWorktree(repo, workspace)];
    assert.match(one.branch, /^session\/\d{4}-\d\d-\d\d-1$/);
    assert.match(two.path, /-2$/);
});

test('With .worktreeinclude exactly what is in it comes along', async () => {
    const workspace = join(folder, 'zwei');
    const repo = shop(workspace);
    put(join(repo, '.worktreeinclude'), 'secrets/*.json\n');
    assert.deepEqual(await localFiles(repo), ['secrets/key.json']);
});

test('Two projects with the same name don’t share a folder', async () => {
    const workspace = join(folder, 'drei');
    const [one, two] = [shop(workspace), shop(workspace, 'projects/privat/shop')];
    await createWorktree(one, workspace, { name: 'a', branch: 'a' });
    assert.equal(worktreeFolder(one, workspace), join(workspace, 'worktrees/shop'));
    assert.equal(worktreeFolder(two, workspace), join(workspace, 'worktrees/privat-shop'));
});

test('A worktree may only go if nothing gets lost', async () => {
    const workspace = join(folder, 'vier');
    const repo = shop(workspace);
    const { path } = await createWorktree(repo, workspace, { name: 'preise', branch: 'preise' });
    assert.equal(await whyKeep(path), '');
    put(join(path, 'neu.ts'), 'x');
    assert.match(await whyKeep(path), /ohne Commit/);
    git(path, 'add', '-A');
    git(path, 'commit', '-qm', 'neu');
    assert.match(await whyKeep(path), /nicht im Hauptzweig/);
    await assert.rejects(removeWorktree(path), /bleibt/);
    git(repo, 'cherry-pick', 'preise');
    assert.equal(await whyKeep(path), '');
    put(join(path, '.env'), 'A=anders');
    assert.match(await whyKeep(path), /\.env/);
    put(join(path, '.env'), 'A=1');
    git(repo, 'merge', '-q', '--no-edit', 'preise');
    await removeWorktree(path);
    assert.equal(existsSync(path), false);
    assert.equal(git(repo, 'branch', '--list', 'preise').trim(), '');
    await assert.rejects(removeWorktree(repo));
});

test('Hooks: the path comes from the app, an error stops it, the key is not in the command', async () => {
    const server = createServer((request, response) => {
        const isKnown = request.headers.authorization === 'Bearer geheim' && request.headers['x-voer-event'] === 'WorktreeCreate';
        response.writeHead(isKnown ? 200 : 422).end(isKnown ? '/w/worktrees/shop/x' : 'geht nicht');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
        const file = join(folder, "mit ' Zeichen.curl");
        const { port } = server.address() as { port: number };
        writeFileSync(file, `url = "http://127.0.0.1:${port}/hook"\nheader = "Authorization: Bearer geheim"\n`);
        const hooks = worktreeHooks(file) as Record<string, { hooks: { command: string }[] }[]>;
        const ask = (event: string) =>
            new Promise<{ code: number | null; out: string; error: string }>((done) => {
                void import('node:child_process').then(({ execFile }) => {
                    const child = execFile('/bin/sh', ['-c', hooks[event]?.[0]?.hooks[0]?.command ?? ''], (error, out, stderr) => done({ code: error ? Number(error.code) : 0, out, error: stderr }));
                    child.stdin?.end('{}');
                });
            });
        assert.doesNotMatch(JSON.stringify(hooks), /geheim/);
        assert.deepEqual(await ask('WorktreeCreate'), { code: 0, out: '/w/worktrees/shop/x\n', error: '' });
        const failed = await ask('WorktreeRemove');
        assert.deepEqual([failed.code, failed.out], [1, '']);
        assert.match(failed.error, /geht nicht/);
        // If the app fails, no command may fail because of it.
        assert.equal((await ask('PreToolUse')).code, 0);
    } finally {
        server.close();
    }
});

test('Only a real call of git worktree add is refused', () => {
    for (const command of [
        'git worktree add ../x -b x',
        'cd /tmp && git worktree add x',
        'git -C /a/b worktree add x',
        'A=1 git -c core.x=1 worktree add x',
        'echo $(git worktree add x)',
        'if true; then git worktree add x; fi',
        'npm test\ngit   worktree   add x',
    ])
        assert.ok(addsWorktree(command), command);
    for (const command of [
        'D=~/x; ls "$D"; date',
        'git worktree list',
        'git commit -m "docs: explain git worktree add"',
        "grep -rn 'git worktree add' src",
        "python3 - <<'E'\ngit worktree add x\nE\necho fertig",
        'cat > a.md <<EOF\n  git worktree add x\nEOF',
        'git log --oneline; echo worktree add',
    ])
        assert.ok(!addsWorktree(command), command);
    assert.equal(answerToCommand('ls $HOME'), '');
    assert.match(answerToCommand('git worktree add x'), /"permissionDecision":"deny"[\s\S]*create_worktree/);
});

test('Branches: not saved is only what is on no server', () => {
    const refs = ['refs/heads/main\ta\trefs/remotes/origin/main\t\t100', 'refs/heads/neu\tb\t\t\t300', 'refs/heads/weiter\tc\trefs/remotes/origin/weiter\t[ahead 2, behind 1]\t200', 'refs/heads/alt\td\trefs/remotes/origin/alt\t[gone]\t400', 'refs/remotes/origin/main\ta\t\t\t100'].join('\n');
    const tips = parseTips('HEAD -> neu\nweiter, alt\n\n');
    assert.deepEqual([...tips], ['neu', 'weiter', 'alt']);
    assert.deepEqual(parseBranches(refs, tips).map(({ name, state, ahead }) => [name, state, ahead]), [['neu', 'local', 0], ['weiter', 'ahead', 2], ['alt', 'gone', 0], ['main', 'safe', 0]]);
});

test('Project on disk: worktrees with their base branch, branches and what can go', async () => {
    const workspace = join(folder, 'platte');
    const repo = shop(workspace);
    const server = join(folder, 'server.git');
    git(folder, 'init', '-q', '--bare', server);
    git(repo, 'remote', 'add', 'origin', server);
    git(repo, 'push', '-qu', 'origin', 'main');
    git(repo, 'remote', 'set-head', 'origin', 'main');
    git(repo, 'checkout', '-qb', 'next');
    put(join(repo, 'src/b.ts'), 'b');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', 'zweiter');
    assert.deepEqual((await readBranches(repo)).map(({ name, state }) => [name, state]), [['next', 'local'], ['main', 'safe']]);
    git(repo, 'push', '-qu', 'origin', 'next');
    assert.equal((await readBranches(repo)).every(({ state }) => state === 'safe'), true);
    const { path } = await createWorktree(repo, workspace, { name: 'b', branch: 'b', base: 'next' });
    const main = await createWorktree(repo, workspace, { name: 'a', branch: 'a' });
    assert.deepEqual([existsSync(join(path, 'src/b.ts')), existsSync(join(main.path, 'src/b.ts'))], [true, false]);
    await assert.rejects(createWorktree(repo, workspace, { name: 'c', branch: 'c', base: 'fehlt' }), /gibt es nicht/);
    assert.equal(existsSync(join(workspace, 'worktrees/shop/c')), false);
    const projects = await Promise.all([repo, path, main.path].map(readProject));
    assert.deepEqual([projects[0]?.branches, projects[1]?.branches], [{ total: 4, unsaved: 0 }, undefined]);
    const disk = await readProjectDisk(path, projects);
    assert.deepEqual(disk.folders.map((entry) => [entry.isMain, entry.keep]), [[true, 'Hauptordner'], [false, 'Der Zweig ist noch nicht im Hauptzweig'], [false, '']]);
    assert.deepEqual(disk.commits.map(({ subject }) => subject), ['zweiter', 'erster']);
});
