Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => undefined } });

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitHubIssue, GitHubPull } from '../src/shared/github.ts';
import type { OpenTerminal, Project, SessionSummary, Snapshot } from '../src/shared/types.ts';
import { groupTasks, isGroupOpen, liveRepos, placedIn, reasonOf, searchTasks, shownOf, toneOf } from '../src/renderer/github/groups.ts';
import { gitHubSide, masterSideFor, padSide } from '../src/renderer/lib/drawers.ts';
import { age } from '../src/renderer/lib/format.ts';

const pull = (number: number, more: Partial<GitHubPull> = {}): GitHubPull => ({ repo: 'k/shop', number, title: `PR ${number}`, url: `p${number}`, branch: 'feat/x', author: 'kim', isDraft: false, checks: 'ok', checkCount: { green: 1, all: 1 }, review: 'open', openThreads: 0, isMine: true, wantsReview: false, hasConflict: false, labels: [], comments: 0, additions: 1, deletions: 1, files: 1, createdAt: number, updatedAt: number, ...more });
const issue = (number: number, more: Partial<GitHubIssue> = {}): GitHubIssue => ({ repo: 'k/app', number, title: `Issue ${number}`, url: `i${number}`, labels: [], author: 'kim', milestone: '', comments: 0, createdAt: number, isMine: false, updatedAt: number, ...more });
const numbers = (entries: { number: number }[]) => entries.map(({ number }) => number);

test('Needs you: only reasons the app knows for sure', () => {
    const { needed, groups } = groupTasks([pull(1, { checks: 'failed' }), pull(2, { review: 'approved' }), pull(3, { isMine: false, wantsReview: true }), pull(4), pull(5, { isMine: false, checks: 'failed' }), issue(6, { isMine: true, comments: 9 })], 'updated', []);
    assert.deepEqual(numbers(needed), [3, 2, 1]);
    assert.deepEqual(needed.map(reasonOf), ['Deine Prüfung ist gefragt', 'Freigegeben, bereit zum Mergen', 'Checks rot']);
    assert.deepEqual(needed.map(toneOf), ['alert', 'good', 'alert']);
    assert.deepEqual(groups.map(({ entries }) => numbers(entries)), [[6], [5, 4]]);
    assert.equal(toneOf(pull(1, { review: 'approved', openThreads: 1 })), 'alert');
});

test('Groups: automatic updates lie apart, with red checks they stay in their project', () => {
    const bot = { author: 'dependabot', isMine: false };
    const { needed, groups, updates } = groupTasks([pull(1, bot), pull(2, { ...bot, checks: 'failed' }), pull(3, { ...bot, repo: 'k/app' }), pull(4, { ...bot, wantsReview: true }), issue(5)], 'important', []);
    assert.deepEqual([numbers(needed), numbers(updates)], [[4], [3, 1]]);
    assert.deepEqual(groups.map(({ repo, entries }) => [repo, numbers(entries)]), [['k/app', [5]], ['k/shop', [2]]]);
});

test('Groups: with “important first” projects with an open session are in front, otherwise the order decides', () => {
    const entries = [issue(9, { repo: 'k/b' }), issue(5, { repo: 'k/c', createdAt: 50 }), issue(3, { repo: 'k/a' })];
    const repos = (order: Parameters<typeof groupTasks>[1]) => groupTasks(entries, order, ['k/a']).groups.map(({ repo }) => repo.slice(2)).join('');
    assert.deepEqual([repos('important'), repos('updated'), repos('newest'), repos('repo')], ['abc', 'bca', 'cba', 'abc']);
});

test('Groups: open on their own only with a session, then as the person left them, and while searching always', () => {
    assert.deepEqual([isGroupOpen(undefined, true, false), isGroupOpen(undefined, false, false)], [true, false]);
    assert.deepEqual([isGroupOpen(false, true, false), isGroupOpen(true, false, false), isGroupOpen(false, false, true)], [false, true, true]);
    const list = (length: number) => Array.from({ length }, (_, index) => index);
    assert.deepEqual([shownOf(list(7), false).length, shownOf(list(8), false).length, shownOf(list(300), true).length], [7, 6, 300]);
});

test('Search: number, title, project and label, all words have to fit', () => {
    const entries = [issue(12, { labels: [{ name: 'bug', color: '#f00' }] }), issue(3, { title: 'Bug in the cart' }), pull(12)];
    const found = (filter: string) => numbers(searchTasks(entries, filter));
    assert.deepEqual([found('bug'), found('#12 app'), found('  '), found('k/shop')], [[12, 3], [12], [12, 3, 12], [12]]);
});

test('A session counts for the one project it works on, the master and ended ones for none', () => {
    const project = (path: string, github: string): Project => ({ path, name: path, branch: 'main', github, lastCommitAt: 0 }) as Project;
    const session = (id: string, state: SessionSummary['state'], repos: string[]) => ({ id, state, repos }) as SessionSummary;
    const data = {
        projects: [project('/w', 'k/w'), project('/a', 'k/a'), project('/a-tree', 'k/a'), project('/b', 'k/b'), project('/c', 'k/c'), project('/d', '')],
        sessions: [session('m', 'busy', ['/c']), session('1', 'ready', ['/w', '/a-tree', '/b']), session('2', 'ended', ['/c']), session('3', 'paused', []), session('4', 'busy', ['/d'])],
        terminals: [{ role: 'master', sessionId: 'm' }, { sessionId: '3', project: '/b' }] as OpenTerminal[],
        remotes: [{ state: 'busy', isAway: false, github: 'k/far' }, { state: 'busy', isAway: true, github: 'k/gone' }],
        settings: { workspace: '/w' },
    } as unknown as Snapshot;
    assert.deepEqual(liveRepos(data), ['k/a', 'k/b', 'k/far']);
});

test('Sides: GitHub is always opposite the master, choosing its side moves the master', () => {
    assert.deepEqual([gitHubSide('left'), gitHubSide('right')], ['right', 'left']);
    for (const wanted of ['left', 'right'] as const) {
        assert.equal(gitHubSide(masterSideFor(wanted)), wanted);
        assert.notEqual(masterSideFor(wanted), wanted);
    }
});

test('Sides: the notepads give way to the master, without it to GitHub', () => {
    const side = (masterSide: 'left' | 'right', isMasterOpen: boolean, isGitHubOpen: boolean) => padSide({ masterSide, isMasterOpen, isGitHubOpen });
    assert.deepEqual([side('left', false, false), side('right', false, false)], ['right', 'right']);
    assert.deepEqual([side('left', true, false), side('right', true, true)], ['right', 'left']);
    assert.deepEqual([side('left', false, true), side('right', false, true)], ['left', 'right']);
});

test('Roadmap: a changed status moves the entry, an unknown one changes nothing', () => {
    const item = { id: 'x', kind: 'issue' as const, title: '', repo: '', number: 1, url: '', isClosed: false, tags: [], labels: [] };
    const columns = [{ name: 'Open', option: 'o1', color: '', items: [item] }, { name: 'Done', option: 'o2', color: '', items: [] }];
    assert.deepEqual(placedIn(columns, 'x', 'o2').map(({ items }) => items.length), [0, 1]);
    assert.equal(placedIn(columns, 'y', 'o2'), columns);
});

test('Age: one short word', () => {
    const [minute, hour, day] = [60_000, 3_600_000, 86_400_000];
    assert.deepEqual([0, 20 * minute, 3 * hour, day, 5 * day, 21 * day, 100 * day, 800 * day].map((ago) => age(1e12 - ago, 1e12)), ['1 Min.', '20 Min.', '3 Std.', '1 Tag', '5 Tage', '3 Wochen', '3 Monate', '2 Jahre']);
});
