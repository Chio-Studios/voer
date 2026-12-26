import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readSettings } from '../src/main/app/store.ts';
import { createKnown } from '../src/main/app/known.ts';
import { parseBranches } from '../src/main/projects/branches.ts';
import { readProject } from '../src/main/projects/git.ts';
import { delivers, runsOnPush } from '../src/main/projects/push-live.ts';
import { pushBranches, readPushCommits, readPushPlan, whyRejected } from '../src/main/projects/push.ts';
import { firstChoice, groupPlan, projectText } from '../src/renderer/push/plan.ts';
import type { PushRule } from '../src/shared/push.ts';
import type { Snapshot } from '../src/shared/types.ts';

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'workspace-push-')));
after(() => rmSync(folder, { recursive: true, force: true }));

/** Stands in for ssh: runs Git's command on a folder here, GitHub is never asked. */
const SSH = join(folder, 'ssh.sh');
mkdirSync(join(folder, 'server/t'), { recursive: true });
writeFileSync(SSH, `#!/bin/sh\nfor last; do :; done\ncd '${folder}/server' && eval "$last"\n`);
chmodSync(SSH, 0o755);
// Like a global setting of the person, the one of a repo would need trust.
process.env.GIT_SSH_COMMAND = SSH;

const plain = { rules: {} as Record<string, PushRule>, writable: [] as string[] };

function project(name: string) {
    const path = join(folder, 'projects/t', name, 'source');
    const server = join(folder, 'server/t', `${name}.git`);
    mkdirSync(path, { recursive: true });
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', server]);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: path, stdio: 'pipe' }).toString().trim();
    git('init', '-q', '-b', 'main');
    for (const [key, value] of [['user.name', 'K'], ['user.email', 'k@example.com'], ['commit.gpgsign', 'false'], ['core.hooksPath', join(path, '.git/hooks')], ['push.followTags', 'true']] as const) git('config', key, value);
    git('remote', 'add', 'origin', `git@github.com:t/${name}.git`);
    const commit = (file: string, text = file) => {
        mkdirSync(join(path, file, '..'), { recursive: true });
        writeFileSync(join(path, file), text);
        git('add', '-A');
        git('commit', '-qm', `feat: ${file}`);
    };
    const onServer = (ref: string) => execFileSync('git', ['--git-dir', server, 'rev-parse', '--verify', '--quiet', ref]).toString().trim();
    commit('eins.txt');
    git('push', '-q', '-u', 'origin', 'main');
    return { path, git, commit, onServer };
}

const live = { branch: 'main', isLiveAccepted: false };

test('Simple branch: preselected, uploaded, without tags and without the open file', async () => {
    const { path, git, commit, onServer } = project('laden');
    commit('zwei.txt');
    git('tag', '-a', 'v1', '-m', 'v1');
    writeFileSync(join(path, 'offen.txt'), 'x');
    const entry = await readProject(path);
    const [plan] = await readPushPlan([entry], plain);
    assert.ok(plan);
    assert.deepEqual([plan.branches[0]?.commits, plan.branches[0]?.isNew, plan.branches[0]?.live, plan.changed], [1, false, 'no', 1]);
    assert.equal(firstChoice([plan]).size, 1);
    assert.equal(projectText(plan, Date.now()), 'main, 1 Commit, heute. 1 Datei noch nicht committet, bleibt hier');
    assert.deepEqual((await readPushCommits(path, 'main')).map(({ subject }) => subject), ['feat: zwei.txt']);
    const { head } = plan.branches[0] ?? { head: '' };
    assert.deepEqual(await pushBranches(entry, [{ ...live, head: 'veraltet' }], plain), [{ branch: 'main', error: 'Der Zweig hat sich inzwischen geändert. Sieh ihn dir noch einmal an.' }]);
    assert.deepEqual(await pushBranches(entry, [{ ...live, head }], plain), [{ branch: 'main', error: '' }]);
    assert.equal(onServer('main'), head);
    assert.throws(() => onServer('v1'));
    assert.deepEqual(await readPushPlan([entry], plain), []);
    assert.match(git('status', '--porcelain'), /offen\.txt/);
});

test('A branch that follows main never lands on main', async () => {
    const { path, git, commit, onServer } = project('folgt');
    const before = onServer('main');
    git('checkout', '-q', '-b', 'neu', '--track', 'origin/main');
    commit('neu.txt');
    const entry = await readProject(path);
    const [plan] = await readPushPlan([entry], plain);
    assert.equal(plan?.branches[0]?.isNew, true);
    assert.equal(groupPlan(plan ? [plan] : []).decide.length, 1);
    assert.deepEqual(await pushBranches(entry, [{ branch: 'neu', head: plan?.branches[0]?.head ?? '', isLiveAccepted: false }], plain), [{ branch: 'neu', error: '' }]);
    assert.equal(onServer('main'), before);
    assert.equal(onServer('neu'), git('rev-parse', 'neu'));
});

test('Newer things on GitHub are never overwritten, even if nobody here knows yet', async () => {
    const { path, git, commit, onServer } = project('neuer');
    commit('dort.txt');
    git('push', '-q', 'origin', 'main');
    const there = onServer('main');
    git('reset', '-q', '--hard', 'HEAD~1');
    commit('hier.txt');
    const entry = await readProject(path);
    const [known] = await readPushPlan([entry], plain);
    assert.equal(known?.branches[0]?.behind, 1);
    assert.equal(firstChoice(known ? [known] : []).size, 0);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD~1');
    const [unaware] = await readPushPlan([entry], plain);
    assert.equal(unaware?.branches[0]?.behind, 0);
    assert.deepEqual(await pushBranches(entry, [{ ...live, head: unaware?.branches[0]?.head ?? '' }], plain), [{ branch: 'main', error: 'Auf GitHub gibt es Neueres, das hier fehlt.' }]);
    assert.equal(onServer('main'), there);
});

test('Live only after confirming, locked not at all, the project’s own check counts', async () => {
    const { path, commit, onServer } = project('live');
    const before = onServer('main');
    commit('.github/workflows/ausliefern.yml', 'on:\n  push:\n    branches: [main]\njobs:\n  x:\n    steps:\n      - run: rsync dist server:\n');
    const entry = await readProject(path);
    const read = async (rules: Record<string, PushRule>) => (await readPushPlan([entry], { ...plain, rules }))[0];
    const plan = await read({});
    const head = plan?.branches[0]?.head ?? '';
    assert.deepEqual([plan?.branches[0]?.live, plan?.branches[0]?.liveSign], ['yes', 'ausliefern.yml']);
    assert.equal((await read({ 't/live:main': 'safe' }))?.branches[0]?.live, 'no');
    assert.equal((await read({ 't/live:main': 'live' }))?.branches[0]?.live, 'yes');
    assert.equal((await read({ 't/live': 'never' }))?.blocked, 'rule');
    assert.match((await pushBranches(entry, [{ ...live, head }], plain))[0]?.error ?? '', /nicht bestätigt/);
    await assert.rejects(pushBranches(entry, [{ ...live, head, isLiveAccepted: true }], { ...plain, rules: { 't/live': 'never' } }), /gesperrt/);
    const hook = join(path, '.git/hooks/pre-push');
    writeFileSync(hook, '#!/bin/sh\necho "Tests rot" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    assert.match((await pushBranches(entry, [{ ...live, head, isLiveAccepted: true }], plain))[0]?.error ?? '', /Tests rot/);
    assert.equal(onServer('main'), before);
    rmSync(hook);
    assert.deepEqual(await pushBranches(entry, [{ ...live, head, isLiveAccepted: true }], plain), [{ branch: 'main', error: '' }]);
});

test('Hosting files raise suspicion, so do foreign repos and another push target', async () => {
    const { path, git, commit } = project('docker');
    commit('apps/web/Dockerfile');
    const entry = await readProject(path);
    const [plan] = await readPushPlan([entry], { rules: {}, writable: ['t/anderes'] });
    assert.deepEqual([plan?.branches[0]?.live, plan?.branches[0]?.liveSign, plan?.isForeign], ['maybe', 'Dockerfile', true]);
    git('remote', 'set-url', '--push', 'origin', 'git@example.com:t/docker.git');
    assert.equal((await readPushPlan([entry], plain))[0]?.blocked, 'remote');
});

test('Workflows: does it run on a push to this branch, does it deploy?', () => {
    const on = (text: string) => runsOnPush(`name: x\non:${text}\njobs:\n  a:\n    steps: []\n`, 'main');
    for (const text of [' push', ' [push, pull_request]', '\n  push:', '\n  push:\n    branches: [main]', '\n  push:\n    branches:\n      - "ma*"', '\n  push:\n    branches:\n    - main', '\n  push:\n    paths: [a]', "\n  push:\n    branches-ignore: ['x']", '\n  - push', '\n  push:\n    tags: [v1]\n    branches: [main]']) assert.equal(on(text), true, text);
    for (const text of [' pull_request', '\n  pull_request:\n    branches: [main]', "\n  push:\n    tags: ['v*']", '\n  push:\n    branches: [next]', '\n  push:\n    branches: ["**", "!main"]', '\n  push:\n    branches-ignore: [main]', '\n  workflow_dispatch:', '\n  # push:\n  workflow_dispatch:']) assert.equal(on(text), false, text);
    assert.equal(delivers('steps:\n  - run: pnpm test # später deploy'), false);
    assert.equal(delivers('jobs:\n  x:\n    environment: production'), true);
    assert.equal(delivers('uses: actions/deploy-pages@v4'), true);
});

test('Reasons, rules and branch names', () => {
    assert.match(whyRejected('remote: error: GH006: Protected branch update failed\n ! [remote rejected] main'), /geschützt/);
    assert.match(whyRejected('ssh: Could not resolve hostname github.com'), /Git sagt|erreichen/);
    assert.match(whyRejected('fatal: unable to access: Could not resolve host: github.com'), /erreichen/);
    assert.match(whyRejected('', true), /zu lange/);
    assert.deepEqual(readSettings({ pushRules: { 'a/b': 'never', 'a/b:feat/x': 'live', 'a/c': 'quatsch', unsinn: 'live' } }).pushRules, { 'a/b': 'never', 'a/b:feat/x': 'live' });
    const known = createKnown(() => ({}) as Snapshot);
    assert.equal(known.localBranch('feat/ümlaut-1'), 'feat/ümlaut-1');
    for (const name of ['--force', 'a b', 'a..b', 'a:b', '']) assert.throws(() => known.localBranch(name));
});

test('Never pushed means not saved, even if a target is already entered', () => {
    const main = 'refs/heads/main\tabc\trefs/remotes/origin/main\t[gone]\t1';
    assert.equal(parseBranches(main, new Set(['main']))[0]?.state, 'local');
    assert.equal(parseBranches(`${main}\nrefs/remotes/origin/next\tabc\t\t\t1`, new Set(['main']))[0]?.state, 'gone');
});

test('Own checks before the push are named, also through core.hooksPath, but only executable ones', async () => {
    const { path, git, commit } = project('pruefung');
    commit('zwei.txt');
    const seen = async () => (await readPushPlan([await readProject(path)], plain))[0]?.hasOwnCheck;
    assert.equal(await seen(), false);
    mkdirSync(join(path, '.husky'));
    writeFileSync(join(path, '.husky/pre-push'), '#!/bin/sh\nexit 0\n');
    git('config', 'core.hooksPath', '.husky');
    assert.equal(await seen(), false);
    chmodSync(join(path, '.husky/pre-push'), 0o755);
    assert.equal(await seen(), true);
});
