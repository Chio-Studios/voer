import { groupsOf, passAll } from '../src/renderer/overview/approval-groups.ts';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readSettings } from '../src/main/app/store.ts';
import { ApprovalList } from '../src/main/approvals/approval-list.ts';
import { Approvals, parseIssue } from '../src/main/approvals/Approvals.ts';
import { Problems } from '../src/main/app/problems.ts';
import { GitHubFeed } from '../src/main/github/github-feed.ts';
import { IssueWatch } from '../src/main/github/issues.ts';
import { checkIsIssue } from '../src/main/github/github-write.ts';
import type { ApprovalIssue } from '../src/shared/approvals.ts';
import type { OpenTerminal, Project, SessionSummary } from '../src/shared/types.ts';

const folder = mkdtempSync(join(tmpdir(), 'workspace-approvals-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const terminal = (id: string, sessionId: string, more = {}): OpenTerminal => ({ id, kind: 'claude', cwd: '/', title: '', sessionId, running: true, ...more });
const wish = (title: string, more = {}) => ({ project: '', title, changes: 'Der Button ist jetzt blau', check: 'Startseite öffnen', url: '', issue: '', ...more });

function setup(name: string, repos: { closesIssues?: string[]; keepIssuesOpen?: string[] } = {}) {
    const path = join(folder, `${name}.json`);
    const list = new ApprovalList(path, () => undefined);
    const log: string[] = [];
    const terminals = [terminal('t1', 's1', { project: '/p/laden' }), terminal('t2', 's2')];
    const world = { failure: '', terminals };
    const approvals = new Approvals(list, {
        state: () => ({
            projects: [{ path: '/p/laden', github: 'kim/laden' }, { path: '/p/lager', github: 'kim/lager' }] as Project[],
            sessions: [{ id: 's1', repos: ['/p/laden'] }, { id: 's2', repos: ['/w', '/p/lager'] }] as SessionSummary[],
            terminals: world.terminals,
            settings: { ...readSettings(repos), workspace: '/w' },
        }),
        closeIssue: async ({ repo, number }: ApprovalIssue) => {
            if (world.failure) throw new Error(world.failure);
            log.push(`schließt ${repo}#${number}`);
        },
        openSession: (id) => (log.push(`öffnet ${id}`), terminal('neu', id, { running: false })),
        handOver: (id, text) => {
            if (world.failure) throw new Error(world.failure);
            log.push(`${id}: ${text}`);
        },
        newSession: (project) => (log.push(`neue Session für ${project}`), terminal('frisch', 's9')),
        showPage: (id, { url }) => void log.push(`${id} zeigt ${url}`),
        ownerName: () => 'Kim',
    });
    return { path, list, log, approvals, world, first: () => list.entries[0]?.id ?? '' };
}

test('Adding an approval: project of the session, issue in every notation, unknown things are refused', () => {
    const { list, approvals, path } = setup('eintragen');
    assert.match(approvals.request('t1', wish('Blauer Button', { issue: '#12', url: 'http://localhost:3000/a' })), /Only Kim/);
    approvals.request('t2', wish('Lagerliste'));
    assert.deepEqual(list.entries.map(({ title, project, issue }) => [title, project, issue]), [['Lagerliste', '/p/lager', undefined], ['Blauer Button', '/p/laden', { repo: 'kim/laden', number: 12 }]]);
    assert.deepEqual(['a/b#7', 'https://github.com/a/b/issues/7', '7'].map((text) => parseIssue(text, 'a/b')), Array(3).fill({ repo: 'a/b', number: 7 }));
    assert.throws(() => parseIssue('bald', 'a/b'), /not an issue/);
    for (const bad of [wish(''), wish('x', { check: '' }), wish('x', { project: '/etc' }), wish('x', { url: 'file:///etc/hosts' }), wish('x', { url: 'javascript:1' })]) assert.throws(() => approvals.request('t1', bad));
    approvals.request('t1', wish('blauer button'));
    assert.equal(list.entries.length, 2);
    assert.deepEqual(new ApprovalList(path, () => undefined).entries, list.entries);
});

test('OK: closes the linked issue only if that is switched on or the button says so, and stays after an error', async () => {
    const open = setup('passt', { closesIssues: ['Kim/Laden'] });
    open.approvals.request('t1', wish('Eins', { issue: '12' }));
    const id = open.first();
    open.world.failure = 'kein Netz';
    await assert.rejects(open.approvals.pass(id), /kein Netz/);
    assert.equal(open.list.entries[0]?.state, 'open');
    open.world.failure = '';
    const [first, second] = [open.approvals.pass(id), open.approvals.pass(id)];
    await assert.rejects(second, /läuft schon/);
    await first;
    assert.deepEqual([open.log, open.list.entries[0]?.state], [['schließt kim/laden#12'], 'passed']);
    await assert.rejects(async () => open.approvals.pass(id), /gibt es nicht mehr/);

    // Neither the default nor a setting from before closes anything unnoticed.
    for (const [name, repos] of Object.entries({ standard: {}, frueher: { keepIssuesOpen: ['kim/lager'] }, beides: { closesIssues: ['kim/laden'], keepIssuesOpen: ['Kim/Laden'] } })) {
        const kept = setup(name, repos);
        kept.approvals.request('t1', wish('Zwei', { issue: '13' }));
        await kept.approvals.pass(kept.first());
        assert.deepEqual([kept.log, kept.list.entries[0]?.state], [[], 'passed'], name);
    }
    const once = setup('einmal');
    once.approvals.request('t1', wish('Drei', { issue: '14' }));
    await once.approvals.pass(once.first(), true);
    assert.deepEqual(once.log, ['schließt kim/laden#14']);
});

test('Not OK: only with text, lands in the input, even if the session is closed', async () => {
    const { approvals, list, log, world, first } = setup('zurueck');
    approvals.request('t1', wish('Eins', { url: 'http://localhost:3000/' }));
    const id = first();
    approvals.showPage(id);
    assert.throws(() => approvals.giveBack(id, '  '), /was nicht passt/);
    world.failure = 'wartet auf eine Antwort';
    await assert.rejects(approvals.giveBack(id, 'Zu hell'), /wartet/);
    assert.equal(list.entries[0]?.state, 'open');
    world.failure = '';
    await approvals.giveBack(id, 'Zu hell');
    assert.deepEqual([list.entries[0]?.state, list.entries[0]?.feedback], ['returned', 'Zu hell']);
    world.terminals = [];
    await approvals.giveBack(id, 'Immer noch');
    assert.deepEqual(log, ['t1 zeigt http://localhost:3000/', 't1: Abnahme „Eins“: Das passt noch nicht. Zu hell', 'öffnet s1', 'neu: Abnahme „Eins“: Das passt noch nicht. Immer noch']);
    approvals.request('t1', wish('Eins', { project: '/p/laden' }));
    assert.deepEqual(list.entries.map(({ state, feedback }) => [state, feedback]), [['open', undefined]]);
    await approvals.giveBack(first(), 'Weg');
    assert.equal(log.at(-1), 'neue Session für /p/laden');
    approvals.remove(first());
    assert.equal(list.entries.length, 0);
});

test('A pull request is never closed as an issue, protected repos survive saving', async () => {
    const bin = join(folder, 'bin');
    mkdirSync(bin);
    const log = join(folder, 'gh.txt');
    writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nconst args = process.argv.slice(2);require('fs').appendFileSync(${JSON.stringify(log)}, args.join(' ') + '\\n');const number = Number(args[1].split('/').at(-1));console.log(JSON.stringify({ number, ...(number === 9 ? { pull_request: {} } : {}) }))`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
        await checkIsIssue('a/b', 8);
        await assert.rejects(checkIsIssue('a/b', 9), /Pull Request/);
        await assert.rejects(checkIsIssue('a/b/../c', 9), /Unbekannt/);
        const github = { login: '', own: [], pulls: [], issues: [], boards: [], deploys: [], updatedAt: 0, warnings: [], error: '' };
        const feed = new GitHubFeed({ state: () => ({ projects: [], github, builds: [], buildsAt: 0, freshIssues: [], settings: readSettings({ keepIssuesOpen: ['a/b'] }) }), publish: () => undefined, problems: new Problems(() => undefined), watch: new IssueWatch(join(folder, 'issues.json')), onNewIssues: () => undefined, isWatching: () => false });
        await assert.rejects(feed.setIssueState({ kind: 'issue', repo: 'A/b', number: 8, title: '' }, 'not_planned'), /schließt die App keine Issues/);
        assert.equal(readFileSync(log, 'utf8'), 'api repos/a/b/issues/8\napi repos/a/b/issues/9\n');
    } finally {
        process.env.PATH = path;
    }
    assert.deepEqual(readSettings({ keepIssuesOpen: ['a/b', 'kaputt'] }).keepIssuesOpen, ['a/b']);
    assert.deepEqual([readSettings({}).keepIssuesOpen, readSettings({ keepIssuesOpen: ['a/b'] }).closesIssues], [[], []]);
});

test('Approve all: per project, without what was sent back, and one error does not stop the others', async () => {
    const entry = (id: string, project: string, more = {}) => ({ id, project, title: id, changes: '', check: '', terminalId: '', createdAt: 0, state: 'open' as const, ...more });
    const list = [entry('a', '/x', { issue: { repo: 'o/x', number: 1 } }), entry('b', '/y', { issue: { repo: 'o/y', number: 2 } }), entry('c', '/x'), entry('d', '/x', { state: 'returned' as const })];
    assert.deepEqual(groupsOf(list, { closesIssues: ['O/X'], keepIssuesOpen: [] }).map(({ project, open, closing }) => [project, open.map(({ id }) => id).join(''), closing]), [['/x', 'ac', 1], ['/y', 'b', 0]]);
    const [passed, steps]: [string[], number[]] = [[], []];
    const failed = await passAll(list, async (id) => (id === 'b' ? Promise.reject(new Error('kein Netz')) : void passed.push(id)), (done) => steps.push(done));
    assert.deepEqual([passed.join(''), failed, steps], ['acd', 1, [1, 2, 3, 4]]);
});
