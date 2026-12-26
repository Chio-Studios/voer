import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { explainGitHub } from '../src/main/app/problems.ts';
import { readDeploys, readGitHub, readLabels, readPull, readRuns, repoName } from '../src/main/github/github.ts';
import { slug, worktreeFolder } from '../src/main/projects/worktrees.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));


test('GitHub: repo names, state of a PR, folder names for worktrees', () => {
    assert.equal(repoName('https://github.com/studio/shop-mono.git\n'), 'studio/shop-mono');
    assert.equal(repoName('git@github.com:a/b.c.git'), 'a/b.c');
    assert.equal(repoName('https://gitlab.com/a/b'), '');
    const pull = readPull({ number: 4, title: 't', author: { login: 'ich' }, reviewDecision: 'CHANGES_REQUESTED', reviewThreads: { nodes: [{ isResolved: false }, { isResolved: true }] }, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }, 'a/b', 'ich');
    assert.deepEqual([pull.checks, pull.review, pull.openThreads, pull.isMine, pull.wantsReview], ['failed', 'changes', 1, true, false]);
    assert.deepEqual(readLabels({ nodes: [{ name: 'a', color: '0e8a16' }, { name: 'b', color: 'red;}' }] }).map(({ color }) => color), ['#0e8a16', '#8b949e']);
    assert.equal(slug('Größe: Löschen & "Überblick" !!'), 'groesse-loeschen-ueberblick');
    assert.equal(worktreeFolder('/x/projects/studio/shop/source', '/x'), '/x/worktrees/shop');
    assert.equal(worktreeFolder('/x/projects/laden', '/x'), '/x/worktrees/laden');
    assert.equal(worktreeFolder('/x/projects/studio/blog/source/web', '/x'), '/x/worktrees/blog-web');
});

test('GitHub Actions and deploys: skipped and superseded ones don’t count', () => {
    const run = (id: number, status: string, conclusion: string | null) => ({ id, status, conclusion, name: 'Test', display_title: 't', head_branch: 'main', run_started_at: '2026-12-23T10:00:00Z', updated_at: '2026-12-23T10:01:00Z', html_url: 'https://x' });
    assert.deepEqual(readRuns('a/b', { workflow_runs: [run(1, 'completed', 'skipped'), run(2, 'in_progress', null), run(3, 'completed', 'timed_out'), run(4, 'completed', 'success')] }).map(({ id, state }) => `${id}${state}`), ['2running', '3failed', '4ok']);
    assert.deepEqual(readRuns('a/b', { message: 'Not Found' }), []);
    const deploy = (environment: string, state: string) => ({ environment, createdAt: '2026-12-20T10:00:00Z', latestStatus: { state, environmentUrl: null, logUrl: null } });
    const found = readDeploys({ deployments: { nodes: [deploy('web', 'ACTIVE'), deploy('web', 'FAILURE'), deploy('alt', 'INACTIVE')] }, latestRelease: { tagName: 'v1', publishedAt: '2026-01-01T00:00:00Z', url: 'https://r' } }, 'a/b', Date.parse('2026-12-23T00:00:00Z'));
    assert.deepEqual(found.map(({ name, state }) => `${name}:${state}`), ['web:ok']);
});

test('GitHub without permission for roadmaps still delivers issues', async () => {
    const bin = join(folder, 'gh-ohne-recht');
    mkdirSync(bin, { recursive: true });
    const scopes = JSON.stringify({ errors: [{ type: 'INSUFFICIENT_SCOPES', message: 'Your token has not been granted the required scopes' }] });
    const viewer = JSON.stringify({ data: { viewer: { login: 'kim' } } });
    const repo = JSON.stringify({ data: { r0: { nameWithOwner: 'firma/shop', viewerPermission: 'WRITE', issues: { nodes: [{ number: 1, title: 'Eins', url: 'u' }] } } } });
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$*" in *projectsV2*) echo '${scopes}'; echo 'gh: required scopes' >&2; exit 1;; *repository*) echo '${repo}';; *) echo '${viewer}';; esac\n`, { mode: 0o755 });
    const before = process.env.PATH;
    process.env.PATH = `${bin}:${before}`;
    try {
        const { login, issues, boards, warnings } = await readGitHub(['firma/shop']);
        assert.deepEqual([login, issues.map(({ title }) => title), boards], ['kim', ['Eins'], []]);
        assert.equal(explainGitHub(warnings[0] ?? '').id, 'github-scopes');
    } finally {
        process.env.PATH = before;
    }
});
