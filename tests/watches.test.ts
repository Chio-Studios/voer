import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { GitHubPull } from '../src/shared/github.ts';
import type { BackgroundShell, OpenTerminal, SessionSummary } from '../src/shared/types.ts';
import { KEEP_RESULT, type Watch } from '../src/shared/watches.ts';
import { watchResult, watchTitle } from '../src/shared/watch-words.ts';
import { saysCancelled } from '../src/main/claude/terminals.ts';
import { readPull } from '../src/main/github/github.ts';
import { TranscriptParser } from '../src/main/transcripts/transcript-parser.ts';
import { ClaudeWatches } from '../src/main/watches/claude-watches.ts';
import { WatchList, type GitHubData } from '../src/main/watches/WatchList.ts';
import { Watches } from '../src/main/watches/Watches.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));

const START = Date.parse('2026-12-25T10:00:00Z');
const MINUTE = 60_000;
const range = { offset: 0, length: 0 };
const time = (at: number) => new Date(START + at).toISOString();

/** A transcript that is written line by line, times in milliseconds after the start. */
function writer(id: string, previous?: string) {
    const parser = new TranscriptParser(id, false);
    const feed = (entry: object) => parser.feed(JSON.stringify(entry), range);
    if (previous) feed({ type: 'derived-from', sessions: [{ id: previous, via: 'clear' }] });
    return {
        call: (at: number, name: string, input: object, answer: string, tool = `${name}${at}`) => {
            feed({ type: 'assistant', timestamp: time(at), message: { content: [{ type: 'tool_use', id: tool, name, input }] } });
            feed({ type: 'user', timestamp: time(at), message: { content: [{ type: 'tool_result', tool_use_id: tool, content: answer }] } });
        },
        notify: (at: number, task: string, inner: string) => feed({ type: 'queue-operation', operation: 'enqueue', timestamp: time(at), content: `<task-notification>\n<task-id>${task}</task-id>\n${inner}\n</task-notification>` }),
        fire: (at: number) => feed({ type: 'system', subtype: 'scheduled_task_fire', taskKind: 'loop', taskId: 'f595f51f', timestamp: time(at), prompt: '/loop x' }),
        feed,
        get summary() {
            return parser.summary();
        },
    };
}

const background = (id: string) => `Command running in background with ID: ${id}. Output is being written to: /private/tmp/claude-501/-x/s/tasks/${id}.output. You will`;
const shell = (taskId: string, sessionId: string, ports: number[] = []): BackgroundShell => ({ pid: 7, taskId, sessionId, label: '', command: '', startedAt: START, ports, output: '' });
const live = (sessionId: string, status = 'idle') => [{ sessionId, status }];
const short = (watches: Watch[]) => watches.map(({ id, state }) => `${id} ${state}`);

test('Watched: start, interim state and end of a monitor', () => {
    const session = writer('a');
    session.call(0, 'Monitor', { command: 'watch.sh', description: 'Checks am PR' }, 'Monitor started (task m1, expires in 30m unless the source ends first).');
    const claude = new ClaudeWatches();
    const read = (at: number, shells = [shell('m1', 'a')]) => claude.read({ sessions: [session.summary], live: live('a'), shells }, START + at);
    assert.deepEqual(short(read(3000)), []);
    assert.deepEqual(read(20_000).map(({ kind, title, state, sessionId, lastWords }) => [kind, title, state, sessionId, lastWords]), [['monitor', 'Checks am PR', 'running', 'a', undefined]]);
    session.notify(MINUTE, 'm1', '<event>3 von 5 grün</event>');
    assert.deepEqual(read(2 * MINUTE).map(({ state, lastWords }) => [state, lastWords]), [['running', '3 von 5 grün']]);
    session.notify(5 * MINUTE, 'm1', '<status>completed</status>');
    session.notify(6 * MINUTE, 'm1', '<status>completed</status>');
    assert.deepEqual(read(7 * MINUTE, []).map(({ state, endedAt }) => [state, endedAt]), [['ok', START + 5 * MINUTE]]);
    assert.deepEqual(read(5 * MINUTE + KEEP_RESULT, []), []);
});

test('Watched: messages inside commands don’t count, servers and what was ended on purpose are missing', () => {
    const session = writer('a');
    session.call(0, 'Bash', { command: 'pnpm test', description: 'Tests' }, background('b1'));
    session.call(0, 'Bash', { command: "echo '<task-notification><task-id>b1</task-id><status>failed</status></task-notification>'" }, 'ok', 'fremd');
    session.call(0, 'Bash', { command: 'pnpm dev', description: 'Server' }, background('b2'), 'server');
    session.call(0, 'Bash', { command: 'sleep 99', description: 'Weg damit' }, background('b3'), 'stopp');
    session.call(MINUTE, 'TaskStop', { task_id: 'b3' }, 'ok');
    const claude = new ClaudeWatches();
    const state = { sessions: [session.summary], live: live('a') };
    assert.deepEqual(short(claude.read({ ...state, shells: [shell('b1', 'a'), shell('b2', 'a', [5173])] }, START + 2 * MINUTE)), ['b1 running']);
    // Without a port in between a server is still one.
    assert.deepEqual(short(claude.read({ ...state, shells: [shell('b1', 'a'), shell('b2', 'a')] }, START + 2 * MINUTE)), ['b1 running']);
    claude.stop('b1');
    assert.deepEqual(claude.read({ ...state, shells: [shell('b1', 'a')] }, START + 2 * MINUTE), []);
});

test('Watched: after /clear the end is in the new transcript', () => {
    const [old, fresh] = [writer('alt'), writer('neu', 'alt')];
    old.call(0, 'Bash', { command: 'pnpm build', description: 'Build' }, background('b1'));
    const claude = new ClaudeWatches();
    const read = (at: number, shells: BackgroundShell[]) => claude.read({ sessions: [old.summary, fresh.summary], live: live('neu'), shells }, START + at);
    assert.deepEqual(read(MINUTE, [shell('b1', 'neu')]).map(({ state, sessionId }) => [state, sessionId]), [['running', 'neu']]);
    fresh.notify(2 * MINUTE, 'b1', '<status>failed</status>');
    assert.deepEqual(read(3 * MINUTE, []).map(({ state, sessionId, hasOutput }) => [state, sessionId, hasOutput]), [['failed', 'neu', true]]);
});

test('Watched: without a process and without an end it was cancelled, also after a restart of the app', () => {
    const session = writer('a');
    session.call(0, 'Bash', { command: 'pnpm build', description: 'Build' }, background('b1'));
    const claude = new ClaudeWatches();
    const read = (at: number) => short(claude.read({ sessions: [session.summary], live: [], shells: [] }, START + at));
    // The end is often written a moment later.
    assert.deepEqual(read(MINUTE), []);
    assert.deepEqual(read(MINUTE + 9000), ['b1 cancelled']);
    assert.deepEqual(read(MINUTE + KEEP_RESULT), []);
    assert.deepEqual(new ClaudeWatches().read({ sessions: [session.summary], live: [], shells: [] }, START + 13 * 60 * MINUTE), []);
});

test('Watched: scheduled wakeup, gone off, replaced, cancelled and across /clear', () => {
    const plan = (session: ReturnType<typeof writer>, at: number) => session.call(at, 'ScheduleWakeup', { delaySeconds: 1200, reason: 'Deploy ansehen' }, 'Next wakeup scheduled for 12:15:00 (in 1200s). If you owe');
    const read = (sessions: ReturnType<typeof writer>[], at: number, status = live(sessions.at(-1)?.summary.id ?? '')) => new ClaudeWatches().read({ sessions: sessions.map(({ summary }) => summary), live: status, shells: [] }, START + at);
    const session = writer('a');
    plan(session, 0);
    assert.deepEqual(read([session], MINUTE).map(({ kind, state, title, dueAt }) => [kind, state, title, dueAt]), [['wakeup', 'running', 'Deploy ansehen', START + 20 * MINUTE]]);
    // Esc in the window leaves no trace, a busy session is only late.
    assert.deepEqual(read([session], 23 * MINUTE), []);
    assert.equal(read([session], 23 * MINUTE, live('a', 'busy')).length, 1);
    assert.deepEqual(read([session], MINUTE, []), []);

    const fresh = writer('b', 'a');
    assert.deepEqual(read([session, fresh], MINUTE).map(({ state, sessionId }) => [state, sessionId]), [['running', 'b']]);
    fresh.fire(20 * MINUTE);
    assert.deepEqual(read([session, fresh], 21 * MINUTE).map(({ state, endedAt }) => [state, endedAt]), [['ok', START + 20 * MINUTE]]);
    plan(fresh, 22 * MINUTE);
    assert.deepEqual(read([session, fresh], 23 * MINUTE).map(({ state, startedAt }) => [state, startedAt]), [['running', START + 22 * MINUTE]]);
    fresh.call(24 * MINUTE, 'ScheduleWakeup', { stop: true }, 'Loop stopped');
    assert.deepEqual(read([session, fresh], 25 * MINUTE), []);
});

test('The app recognizes a cancelled wakeup by the message from Claude Code', () => {
    assert.equal(saysCancelled('\x1b[34;95H\x1b[38;2;168;168;168mPending\x1b[1Cwakeup cancelled\x1b[m\x1b[36;3H\x1b[?25h'), true);
    assert.equal(saysCancelled('\x1b[36;3Habc\x1b[?25h'), false);
});

const pull = (checks: GitHubPull['checks']): GitHubPull => ({ repo: 'k/laden', number: 18, title: 'Offline', url: 'https://x/18', branch: 'z', author: 'kim', isDraft: false, checks, checkCount: { green: 3, all: 5 }, review: 'open', openThreads: 0, isMine: true, wantsReview: false, hasConflict: false, labels: [], comments: 0, additions: 0, deletions: 0, files: 0, createdAt: 0, updatedAt: 0 });
const build = (state: 'running' | 'ok' | 'failed') => ({ repo: 'k/laden', id: 5, name: 'Tests', title: 'x', branch: 'main', state, startedAt: 0, updatedAt: 0, url: 'https://x/5' });
const github = { login: '', own: [], pulls: [pull('running')], issues: [], boards: [], deploys: [{ repo: 'k/laden', kind: 'deploy' as const, name: 'Production', state: 'running' as const, at: 0, url: 'https://x/d' }], updatedAt: 1, warnings: [] as string[], error: '' };

function desk(path: string, data: GitHubData) {
    const world = { ...data, sessions: [] as SessionSummary[], terminals: [{ id: 't', kind: 'claude', cwd: '/', title: 'Laden', sessionId: 's', running: true }] as OpenTerminal[], shells: [] as BackgroundShell[] };
    const seen = { ended: [] as string[], sent: [] as string[], shown: [] as Watch[], touchedAt: 0, killed: [] as number[] };
    const make = () =>
        new Watches(new WatchList(path), {
            state: () => world,
            claude: () => ({ sessions: [], live: [] }),
            publish: (watches) => (seen.shown = watches),
            onEnd: (watch) => seen.ended.push(`${watchTitle(watch)}: ${watchResult(watch)}`),
            stopShell: async (pid) => void seen.killed.push(pid),
            cancelWakeup: async () => true,
            touchedAt: () => seen.touchedAt,
            carryOn: ({ id }, text) => seen.sent.push(`${id} ${text}`),
        });
    return { world, seen, make };
}

test('Created by the person: survives the restart, reports the end once and lets the session carry on', () => {
    const { world, seen, make } = desk(join(folder, 'neustart.json'), { github, builds: [build('running')], buildsAt: 1 });
    const first = make();
    first.add({ kind: 'build', repo: 'k/laden', id: '5' });
    first.setNext('build k/laden 5', 't');
    assert.throws(() => first.setNext('build k/laden 5', 'fremd'));
    assert.deepEqual(short(seen.shown), ['build k/laden 5 running']);

    // Nothing has been queried yet after the restart, that is not an end.
    Object.assign(world, { builds: [], buildsAt: 0 });
    const second = make();
    second.checkGitHub();
    assert.deepEqual(short(seen.shown), ['build k/laden 5 running']);
    Object.assign(world, { builds: [build('failed')], buildsAt: 2 });
    second.checkGitHub();
    second.checkGitHub();
    assert.deepEqual(seen.ended, ['Build „Tests“ von laden: rot']);

    // Whoever is typing or has a question open is not interrupted, not even by a restart in between.
    seen.touchedAt = Date.now();
    second.tick();
    assert.deepEqual(seen.sent, []);
    seen.touchedAt = 0;
    world.sessions = [{ id: 's', state: 'asks' } as SessionSummary];
    const third = make();
    third.tick();
    assert.deepEqual(seen.sent, []);
    world.sessions = [];
    third.tick();
    third.tick();
    assert.equal(seen.sent.length, 1);
    assert.match(seen.sent[0] ?? '', /^t Build „Tests“ von laden: rot\. https:\/\/x\/5\nMach mit dem weiter/);
});

test('Created by the person: PR and deploy, vanished ones, ending, and only what is running', async () => {
    const { world, seen, make } = desk(join(folder, 'arten.json'), { github, builds: [build('ok')], buildsAt: 1 });
    const watches = make();
    watches.add({ kind: 'pull', repo: 'k/laden', id: '18' });
    watches.add({ kind: 'deploy', repo: 'k/laden', id: 'Production' });
    assert.equal(watches.isWaitingForGitHub, true);
    assert.throws(() => watches.add({ kind: 'build', repo: 'k/laden', id: '5' }));
    assert.throws(() => watches.add({ kind: 'pull', repo: 'k/laden', id: '99' }));
    assert.throws(() => watches.add({ kind: 'rm', repo: 'k/laden', id: '18' }));
    // A half answer proves nothing.
    world.github = { ...github, pulls: [], deploys: [], warnings: ['x'] };
    watches.checkGitHub();
    assert.deepEqual(seen.ended, []);
    world.github = { ...github, pulls: [], deploys: [{ ...github.deploys[0]!, state: 'running' }] };
    watches.checkGitHub();
    assert.deepEqual(seen.ended, ['Checks am PR #18 von laden: ohne Ergebnis, nicht mehr zu finden']);
    await watches.end('deploy k/laden Production');
    assert.equal(watches.isWaitingForGitHub, false);
    assert.deepEqual(short(seen.shown), ['pull k/laden 18 cancelled']);
    await assert.rejects(watches.end('gibt es nicht'));
});

test('PR: how many checks are green, skipped ones don’t count', () => {
    const contexts = { checkRunCountsByState: [{ state: 'SUCCESS', count: 3 }, { state: 'IN_PROGRESS', count: 2 }, { state: 'SKIPPED', count: 30 }], statusContextCountsByState: [{ state: 'SUCCESS', count: 1 }] };
    const node = { number: 1, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING', contexts } } }] } };
    assert.deepEqual(readPull(node, 'a/b', 'kim').checkCount, { green: 4, all: 6 });
    assert.deepEqual(readPull({ number: 1 }, 'a/b', 'kim').checkCount, { green: 0, all: 0 });
});
