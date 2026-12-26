import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { AwayWatch } from '../src/main/away/AwayWatch.ts';
import { readSpanWork } from '../src/main/away/span-work.ts';
import { readSettings } from '../src/main/app/store.ts';
import { awayReport, shortWords, workText } from '../src/renderer/away/report.ts';
import type { AwaySpan } from '../src/shared/away.ts';
import type { SessionSummary, Snapshot } from '../src/shared/types.ts';

const MINUTE = 60_000;
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'workspace-away-')));
after(() => rmSync(folder, { recursive: true, force: true }));

test('Away: only after the chosen break, and only for someone who does something in the app again', () => {
    const spans: AwaySpan[] = [];
    const world = { minutes: 20, isFocused: true, idle: 0 };
    const watch = new AwayWatch({ minutes: () => world.minutes, isFocused: () => world.isFocused, idleSeconds: () => world.idle, onReturn: (span) => spans.push(span) }, 0);
    watch.look(5 * MINUTE);
    world.isFocused = false;
    watch.look(30 * MINUTE);
    world.isFocused = true;
    world.idle = 26 * 60;
    watch.look(31 * MINUTE);
    assert.deepEqual(spans, []);
    world.idle = 1;
    watch.look(40 * MINUTE);
    assert.deepEqual(spans, [{ from: 5 * MINUTE, to: 40 * MINUTE - 1000 }]);
    watch.look(41 * MINUTE);
    world.minutes = 0;
    watch.look(200 * MINUTE);
    assert.equal(spans.length, 1);
    assert.deepEqual([undefined, 0, 1, 45].map((awayMinutes) => readSettings({ awayMinutes }).awayMinutes), [20, 0, 5, 45]);
});

const span = { from: 100 * MINUTE, to: 172 * MINUTE };
const session = (id: string, more: Partial<SessionSummary>): SessionSummary => ({ id, title: id, cwd: '/p', repos: ['/p'], startedAt: 0, updatedAt: 0, toolCount: 0, messageCount: 4, mix: [0, 0, 0, 0, 0], topTools: [], usage: {}, lastText: '', lastStep: '', state: 'ready', external: false, ...more });
const data = (sessions: SessionSummary[], more: Partial<Snapshot> = {}) => ({ sessions, terminals: [], projects: [{ path: '/p', name: 'laden', github: 'a/laden' }], approvals: [], github: { issues: [] }, builds: [], statuses: [], settings: { workspace: '/w' }, ...more }) as unknown as Snapshot;

test('Report: what is waiting, what got finished, what is still running', () => {
    const report = awayReport(
        data(
            [
                session('frage', { state: 'asks', updatedAt: 134 * MINUTE, lastStep: 'Soll das Sheet aufgehen?' }),
                session('lead', { state: 'busy', busySince: 118 * MINUTE, lastStep: 'Tests' }),
                session('helfer', { state: 'busy', lead: 'lead', updatedAt: 151 * MINUTE, lastStep: 'App bauen' }),
                session('fleissig', { state: 'busy', lead: 'lead', updatedAt: 171 * MINUTE }),
                session('fertig', { state: 'done', finishedAt: 150 * MINUTE, lastText: 'Der Stichtag bleibt.\n\n- Tests grün' }),
                session('davor', { state: 'done', finishedAt: 90 * MINUTE }),
            ],
            { approvals: [{ id: 'x', project: '/p', title: '', changes: '', check: '', terminalId: 't', sessionId: 'fertig', createdAt: 149 * MINUTE, state: 'open' }], statuses: [{ updatedAt: 1, fiveHours: { used: 46.6, resetsAt: 300 * MINUTE } }] as Snapshot['statuses'], github: { issues: [{ createdAt: 120 * MINUTE }, { createdAt: 10 }] } as unknown as Snapshot['github'], builds: [{ repo: 'a/laden', name: 'CI', branch: 'main', state: 'ok', startedAt: 1, updatedAt: 130 * MINUTE }] as Snapshot['builds'] },
        ),
        span,
    );
    assert.deepEqual(report?.rows.map(({ title, project, kind, text, hasApproval }) => [title, project, kind, text, hasApproval]), [
        ['frage', 'laden', 'asks', 'Soll das Sheet aufgehen?', false],
        ['lead', 'laden', 'working', 'Tests', false],
        ['Worker helfer', 'laden', 'stuck', 'App bauen', false],
        ['fertig', 'laden', 'finished', 'Der Stichtag bleibt.', true],
    ]);
    assert.deepEqual(report?.others, ['1 neues Issue', 'Build von laden grün', '5-Stunden-Limit bei 47 %']);
});

test('Report: nothing new, no window', () => {
    assert.equal(awayReport(data([session('a', { state: 'busy' }), session('b', { state: 'asks', updatedAt: 1 }), session('c', {})]), span), undefined);
});

test('Last statement: short and without markup', () => {
    assert.equal(shortWords('## Fertig\n\nText'), 'Fertig');
    assert.equal(shortWords('```sh\nls\n```\n**Alles** `grün`. Zwei. Drei.'), 'Alles grün. Zwei.');
    assert.equal(shortWords('Siehe [Seite](https://x.y).'), 'Siehe Seite.');
    assert.equal(shortWords(''), '');
    assert.deepEqual([undefined, { sessionId: '', files: 0, commits: 0 }, { sessionId: '', files: 11, commits: 0 }, { sessionId: '', files: 1, commits: 3 }].map(workText), ['', '', '11 Dateien, nichts committet', '1 Datei, 3 Commits']);
});

test('Files and commits of one session in that time, without those of others', async () => {
    const base = Math.floor(Date.now() / 1000) * 1000 - 60 * MINUTE;
    const git = (args: string[], at = base) => execFileSync('git', args, { cwd: folder, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'K', GIT_AUTHOR_EMAIL: 'k@x.y', GIT_COMMITTER_NAME: 'K', GIT_COMMITTER_EMAIL: 'k@x.y', GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } });
    const commit = (name: string, at: number) => {
        writeFileSync(join(folder, name), name);
        git(['add', '-A']);
        git(['commit', '-m', name], at);
    };
    git(['init', '-b', 'main']);
    commit('alt.txt', base);
    commit('eigen.txt', base + 20 * MINUTE);
    commit('fremd.txt', base + 30 * MINUTE);
    for (const [name, at] of [['offen.txt', base + 25 * MINUTE], ['anderer.txt', base + 25 * MINUTE], ['frueher.txt', base]] as const) {
        writeFileSync(join(folder, name), name);
        utimesSync(join(folder, name), at / 1000, at / 1000);
    }
    const work = { startedAt: base, edited: [join(folder, 'offen.txt'), join(folder, 'frueher.txt')], commandTimes: [[base + 20 * MINUTE, base + 20 * MINUTE + 500]] as [number, number][], removals: [] };
    assert.deepEqual(await readSpanWork({ sessionId: 's', repos: [folder], work, from: base + 10 * MINUTE, to: base + 40 * MINUTE }), { sessionId: 's', files: 2, commits: 1 });
});
