import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { gitEnvironment, heldBack, trustRepos } from '../src/main/lib/git-guard.ts';
import { run } from '../src/main/lib/run.ts';
import { diffOverview, readProject } from '../src/main/projects/git.ts';
import { pushBranches, readPushProject } from '../src/main/projects/push.ts';
import { createWorktree } from '../src/main/projects/worktrees.ts';

let folder = '';
let marks = '';
before(() => (folder = realpathSync(mkdtempSync(join(tmpdir(), 'guard-')))));
beforeEach(() => {
    marks = mkdtempSync(join(folder, 'marks-'));
    trustRepos([]);
});
after(() => rmSync(folder, { recursive: true, force: true }));

const ME = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];
const git = (cwd: string, args: string[], input = '') => execFileSync('git', [...ME, ...args], { cwd, input, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();

/** Leaves a mark when something starts it. */
function trap(name: string, more = 'exit 1'): string {
    const path = join(marks, `${name}.sh`);
    writeFileSync(path, `#!/bin/sh\ntouch '${join(marks, name)}'\n${more}\n`, { mode: 0o755 });
    return path;
}
const sprung = () => readdirSync(marks).filter((name) => !name.endsWith('.sh')).sort();
const isHeld = (repo: string) => heldBack().some((entry) => entry.repo === repo);
const keyOf = (repo: string) => heldBack().find((entry) => entry.repo === repo)?.key ?? '';

let count = 0;
function newRepo(): string {
    const repo = join(folder, `repo-${++count}`);
    mkdirSync(repo);
    git(repo, ['init', '-q', '-b', 'main']);
    for (const text of ['one', 'two']) {
        writeFileSync(join(repo, 'a.txt'), text);
        git(repo, ['add', '-A']);
        git(repo, ['commit', '-qm', text]);
    }
    return repo;
}
async function look(repo: string): Promise<void> {
    await readProject(repo).catch(() => undefined);
    await diffOverview(repo, 'working').catch(() => undefined);
    await diffOverview(repo, 'commit').catch(() => undefined);
}
/** Proves that the trap would work with plain Git. */
function springs(repo: string, ...args: string[]): void {
    try {
        git(repo, args);
    } catch {
        // Only the mark counts.
    }
    assert.notDeepEqual(sprung(), []);
}

test('Guard: signatures of commits are not checked while looking', async () => {
    const repo = newRepo();
    const [head, ...message] = git(repo, ['cat-file', 'commit', 'HEAD']).split('\n\n');
    const signed = git(repo, ['hash-object', '-t', 'commit', '-w', '--stdin'], `${head}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n${message.join('\n\n')}\n`);
    git(repo, ['update-ref', 'refs/heads/main', signed]);
    git(repo, ['config', 'log.showSignature', 'true']);
    git(repo, ['config', 'gpg.program', trap('gpg')]);
    await look(repo);
    assert.deepEqual(sprung(), []);
    assert.equal(isHeld(repo), true);
    springs(repo, 'log', '-1');
});

test('Guard: missing objects are not fetched while looking, with old versions of Git neither', async () => {
    const repo = newRepo();
    git(repo, ['config', 'extensions.partialClone', 'origin']);
    git(repo, ['config', 'core.repositoryFormatVersion', '1']);
    git(repo, ['config', 'remote.origin.promisor', 'true']);
    git(repo, ['config', 'remote.origin.url', 'ssh://nobody@localhost/x']);
    git(repo, ['config', 'core.sshCommand', trap('ssh')]);
    const tree = git(repo, ['rev-parse', 'HEAD^{tree}']);
    rmSync(join(repo, '.git/objects', tree.slice(0, 2), tree.slice(2)), { force: true });
    await look(repo);
    assert.deepEqual(sprung(), []);
    assert.equal(isHeld(repo), true);

    const { GIT_NO_LAZY_FETCH: _new, ...old } = gitEnvironment(repo);
    assert.throws(() => execFileSync('git', ['status'], { cwd: repo, env: { ...process.env, ...old }, stdio: 'pipe' }));
    assert.deepEqual(sprung(), []);
    springs(repo, 'status');
});

test('Guard: a repo whose settings cannot be read completely is not read at all', async () => {
    const repo = newRepo();
    writeFileSync(join(repo, '.gitattributes'), '* filter=x\n');
    git(repo, ['config', 'filter.x.clean', trap('filter', 'cat')]);
    appendFileSync(join(repo, '.git/config'), `# ${'x'.repeat(1_100_000)}\n`);
    writeFileSync(join(repo, 'a.txt'), 'six');
    await assert.rejects(run('git', ['status', '--porcelain'], { cwd: repo }), /nicht vollständig lesen/);
    await look(repo);
    assert.deepEqual(sprung(), []);
    assert.deepEqual(heldBack().find((entry) => entry.repo === repo)?.commands, []);
    // Nobody can agree to something the app can't show.
    trustRepos([]);
    springs(repo, 'status');

    const broken = newRepo();
    appendFileSync(join(broken, '.git/config'), '[filter "x"\n');
    await assert.rejects(run('git', ['status'], { cwd: broken }), /nicht vollständig lesen/);
});

test('Guard: a broken .git folder does not lead to the settings of the one above', async () => {
    const outer = newRepo();
    writeFileSync(join(outer, '.gitattributes'), '* filter=x\n');
    git(outer, ['config', 'filter.x.clean', trap('outer', 'cat')]);
    const inner = join(outer, 'inner');
    mkdirSync(join(inner, '.git'), { recursive: true });
    writeFileSync(join(outer, 'a.txt'), 'six');
    await look(inner);
    assert.deepEqual(sprung(), []);
    springs(inner, 'status');
});

test('Guard: every setting that names a program needs trust, the usual ones do not', async () => {
    const repo = newRepo();
    const add = (name: string, value: string) => git(repo, ['config', name, value]);
    const asks = async () => (await run('git', ['status'], { cwd: repo }), isHeld(repo));
    for (const [name, value] of [['core.hooksPath', '.husky/_'], ['credential.helper', 'osxkeychain'], ['filter.lfs.clean', 'git-lfs clean -- %f'], ['merge.ours.driver', 'true'], ['core.editor', 'vim'], ['remote.origin.url', 'git@github.com:a/b.git']] as const) add(name, value);
    assert.equal(await asks(), false);
    for (const name of ['gpg.program', 'gpg.ssh.program', 'gpg.x509.program', 'gpg.ssh.defaultKeyCommand', 'core.sshCommand', 'core.gitProxy', 'core.askPass', 'core.alternateRefsCommand', 'credential.helper', 'credential.https://a.b.helper', 'diff.external', 'diff.x.command', 'diff.x.textconv', 'filter.x.smudge', 'remote.origin.uploadpack', 'remote.origin.receivepack', 'remote.origin.vcs', 'protocol.ext.allow', 'hook.x.command']) {
        add(name, 'something');
        assert.equal(await asks(), true, name);
        git(repo, ['config', '--unset', name]);
        assert.equal(await asks(), false, name);
        if (name === 'credential.helper') add(name, 'osxkeychain');
    }
    const more = join(folder, 'more');
    writeFileSync(more, '[core]\n\tsshCommand = something\n');
    add('include.path', more);
    assert.equal(await asks(), true, 'include');
});

const context = { rules: {}, writable: ['a/b'] };
const AT_GITHUB = 'git@github.com:a/b.git';

test('Guard: after trusting it, a push uses the own SSH command and the hooks of the repo, before it does neither', async () => {
    const repo = newRepo();
    git(repo, ['remote', 'add', 'origin', AT_GITHUB]);
    const there = join(folder, 'server/a/b.git');
    git(folder, ['init', '-q', '--bare', there]);
    // Answers like the server, so that the push really arrives.
    git(repo, ['config', 'core.sshCommand', trap('ssh', `for last; do :; done\ncd '${join(folder, 'server')}' && eval "$last"`)]);
    git(repo, ['config', 'core.hooksPath', '.githooks']);
    mkdirSync(join(repo, '.githooks'));
    for (const name of ['pre-push', 'post-checkout']) writeFileSync(join(repo, '.githooks', name), `#!/bin/sh\ntouch '${join(marks, name)}'\n`, { mode: 0o755 });
    const project = { ...(await readProject(repo)), github: 'a/b' };
    const seen = async () => (await readPushProject(project, context))?.hasOwnCheck;
    assert.equal(await seen(), false);
    const wish = [{ branch: 'main', head: git(repo, ['rev-parse', 'main']), isLiveAccepted: true }];

    const [refused] = await pushBranches(project, wish, context);
    assert.match(refused?.error ?? '', /Vertrau ihm zuerst/);
    await assert.rejects(createWorktree(repo, folder, { name: 'new', branch: 'new' }), /Vertrau ihm zuerst/);
    assert.deepEqual(sprung(), []);

    trustRepos([keyOf(repo)]);
    assert.equal(await seen(), true);
    const [done] = await pushBranches(project, wish, context);
    assert.equal(done?.error, '');
    assert.equal(git(there, ['rev-parse', 'main']), wish[0]?.head);
    assert.deepEqual(sprung(), ['pre-push', 'ssh']);
    const { path } = await createWorktree(repo, folder, { name: 'new', branch: 'new' });
    assert.equal(existsSync(join(path, 'a.txt')), true);
    assert.deepEqual(sprung(), ['pre-push', 'ssh']);
});
