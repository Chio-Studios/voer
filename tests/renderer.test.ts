import type { GitHubPull } from '../src/shared/github.ts';
import { GERMAN } from '../src/shared/speech.ts';
import { pickCamera } from '../src/renderer/hands/camera-choice.ts';
import { assignHands, Caliper, Clutch, openness, Pinch, reach, Smoother, toWindow } from '../src/renderer/hands/geometry.ts';
import { consoleSources } from '../src/renderer/lib/console.ts';
import { ownRepos, pickSimulator, splitServices } from '../src/shared/scope.ts';
import { highlight, splitAt } from '../src/renderer/lib/syntax.ts';
import { markedText, readMarked } from '../src/renderer/lib/marking.ts';
import { waitingAmount } from '../src/main/app/waiting-amount.ts';
import { Pulses, type Fade } from '../src/renderer/lib/pulses.ts';
import { waitingItems } from '../src/renderer/lib/waiting.ts';
import { linePoints, SPAN } from '../src/renderer/system/history.ts';
import { cacheLeft, current, level } from '../src/renderer/panels/claude-values.ts';
import { shortTimeLeft } from '../src/renderer/lib/format.ts';
import { assignSeats } from '../src/renderer/lib/colors.ts';
import { issueIn, liveNow, sessionIn } from '../src/renderer/project/facts.ts';
import { isStuck, teamChips, teams, usageInTeam, workerText } from '../src/renderer/lib/team.ts';
import { usageDays, usageShares } from '../src/renderer/lib/usage.ts';
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => undefined } });

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { BackgroundShell, OpenTerminal, Service, SessionSummary } from '../src/shared/types.ts';
import { parsePatch, reviewText } from '../src/renderer/lib/diff.ts';
import { seenSessions } from '../src/renderer/lib/seen.ts';
import { openTabs } from '../src/renderer/lib/tabs.ts';
import type { Project, Snapshot } from '../src/shared/types.ts';
import { attentionGoals, part, screenRect, type Body } from '../src/renderer/map/attention.ts';
import { WheelGesture, zoomDelta } from '../src/renderer/lib/scroll.ts';
import { newBlock, newWidget, swapWidgets } from '../src/renderer/widgets/kinds.ts';
import { advance, freshTimer, remaining } from '../src/renderer/widgets/focus-timer.ts';
import { daysUntil } from '../src/renderer/widgets/dates.ts';
import { addPoint, sparkline } from '../src/renderer/widgets/value-history.ts';
import { buildState, latestBuilds } from '../src/renderer/lib/builds.ts';
import { readBlocks } from '../src/shared/widgets.ts';
import type { GitHubBuild, GitHubDeploy, GitHubIssue } from '../src/shared/github.ts';
import { filterTasks, isQuietUpdate, sortBoardItems, sortTasks } from '../src/renderer/lib/task-order.ts';
import { sortDays, sortPrompts } from '../src/renderer/widgets/sorting.ts';
import { buildGraph, isBlank, openFirst, type MapNode } from '../src/renderer/map/graph.ts';
import { arrange, fitHeights, focusGrid, grid, toolGrid, worldSize, type Rect } from '../src/renderer/map/layouts.ts';
import { findsOf, stagedAt } from '../src/renderer/intro/finds.ts';
import { BEATS, UNFOLD } from '../src/renderer/intro/timeline.ts';
import { mayLook } from '../src/renderer/intro/wait.ts';
import { letterPath } from '../src/renderer/intro/name.ts';
import { APP_ICONS } from '../src/shared/app-icons.ts';
import { cueFor } from '../src/renderer/lib/cues.ts';
import { MapCamera } from '../src/renderer/map/MapCamera.ts';
import { getOptions } from '../src/renderer/map/options.ts';

test('Patch: line numbers and the changed part', () => {
    const lines = parsePatch('diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@ function a\n gleich\n-const a = 1;\n+const a = 2;\n ende\n\\ No newline at end of file\n');
    assert.deepEqual(lines.map(({ kind, oldLine, newLine }) => [kind, oldLine, newLine]), [['hunk', undefined, undefined], ['same', 3, 3], ['remove', 4, undefined], ['add', undefined, 4], ['same', 5, 5]]);
    assert.deepEqual(lines[2]?.mark, [10, 11]);
});

test('Comments name file, line and code', () => {
    assert.match(reviewText('/r', [{ id: '1', path: 'a.ts', line: 7, code: '  const a = 1;', text: 'warum?' }]), /a\.ts:7 \(`const a = 1;`\)\n {2}warum\?/);
});

test('Bar: whoever needs something is in front, ended ones are missing', () => {
    const session = (id: string, state: SessionSummary['state'], external = false): SessionSummary => ({ id, title: id, cwd: '/', repos: [], startedAt: 0, updatedAt: 0, toolCount: 0, messageCount: 0, mix: [0, 0, 0, 0, 0], topTools: [], usage: {}, lastText: '', lastStep: '', state, external });
    const terminal = (id: string, sessionId: string) => ({ id, kind: 'claude' as const, cwd: '/', title: id, sessionId, running: true });
    const tabs = openTabs({ sessions: [session('a', 'busy'), session('b', 'ended'), session('c', 'asks', true)], terminals: [terminal('t', 'a')] });
    assert.deepEqual(tabs.map((tab) => tab.title), ['c', 'a']);
});

const overlap = (a: Rect, b: Rect) => a.x + a.w > b.x + 0.01 && b.x + b.w > a.x + 0.01 && a.y + a.h > b.y + 0.01 && b.y + b.h > a.y + 0.01;

test('Cards stay in their area and don’t overlap', () => {
    const area = { x: 10, y: 20, w: 900, h: 1000 };
    for (const amount of [1, 5, 18, 39, 240]) {
        const places = grid(amount, area, 2, 0.35);
        assert.equal(places.length, amount);
        for (const [index, a] of places.entries()) {
            assert.ok(a.x >= area.x && a.x + a.w <= area.x + area.w + 0.01 && a.y + a.h <= area.y + area.h + 0.01);
            for (const b of places.slice(index + 1)) assert.ok(!overlap(a, b));
        }
    }
});

function sampleData() {
    const project = (index: number): Project => ({ path: `/p/${index}`, name: `projekt${index}`, github: '', group: '', branch: 'main', changed: 0, ahead: 0, behind: 0, lastCommit: '', lastCommitAt: index, commitDays: [0, 1, index] });
    const session = (index: number): SessionSummary => ({ id: `s${index}`, title: `Session ${index}`, cwd: '/', repos: ['/w', `/p/${index % 7}`, `/p/${(index * 3) % 7}`], startedAt: 0, updatedAt: index * 1000, toolCount: index, messageCount: 1, mix: [1, 0, index, 0, 2], topTools: [['Bash', index]], usage: { '2026-12-23': index }, lastText: '', lastStep: '', state: index % 11 === 0 ? 'done' : 'ended', external: false });
    const note = (index: number) => ({ id: `/n/${index}.md`, path: `/n/${index}.md`, title: `Notiz ${index}`, folder: `ordner${index % 5}`, excerpt: '', links: index ? [`/n/${index - 1}.md`] : [] });
    const many = <T>(amount: number, make: (index: number) => T) => Array.from({ length: amount }, (_, index) => make(index));
    return { sessions: many(120, session), terminals: [], projects: [...many(12, project), { ...project(99), path: '/w', name: 'workspace' }], services: [], shells: [], pages: [], previews: [], remotes: [], operators: [], waitingFiles: 0, orders: [], statuses: [], github: { login: '', own: [], pulls: [], issues: [], boards: [], deploys: [], updatedAt: 0, warnings: [], error: '' }, builds: [], freshIssues: [], buildsAt: 0, projectsAt: 0, problems: [], claudeVersion: '', commands: [], approvals: [], relays: [], watches: [], simulators: [], system: null, notes: [...many(200, note), { ...note(0), id: '/n/projekt3-notiz.md', path: '/n/projekt3-notiz.md', links: [] }], settings: { theme: 'oblivion' as const, fewColors: false, appIcon: 'mask' as const, sound: false, workspace: '/w', projectRoots: [], knowledgeRoots: [], hiddenFolders: [], claudeArgs: [], ownStatusLine: false, showShots: true, issueAlerts: true, updateCheck: true, trustedRepos: [], closesIssues: [], keepIssuesOpen: [], dayFolder: '', dayReviewAt: '', relayText: '', relayAuto: false, awayMinutes: 20, pushRules: {}, projectColors: {}, templates: [], stations: [], widgets: [], isSetUp: true, ownerName: '', editor: '', mailCommand: '', masterRemote: true, masterTitle: 'M', masterAutostart: true, staysInProject: true, separateLogins: true, bars: 'auto' as const, textScale: 1, terminalSize: 13, panels: { steps: true, diff: true, preview: true }, detached: [], language: 'auto' as const }, speech: GERMAN, home: '', editors: [], ready: true };
}

test('The start folder does not count as a project of a session, matching notes belong to the project', () => {
    const graph = buildGraph(sampleData(), 0);
    assert.equal(graph.neighbors.get('/w')?.size, 0);
    assert.equal(graph.byId.get('s8')?.project, '/p/1');
    assert.ok(graph.neighbors.get('/p/3')?.has('/n/projekt3-notiz.md'));
});

test('A session on another device shows its state like an own one, only without a connection it does not', () => {
    const data = sampleData();
    const [own] = data.sessions;
    assert.ok(own);
    const states = ['asks', 'done', 'busy', 'ready', 'paused'] as const;
    const remote = (state: (typeof states)[number], isAway: boolean) => ({ ...own, state, key: `d/${state}${isAway}`, deviceId: 'd', deviceName: 'Laptop', isAway, project: '', folder: '', github: '', workers: 0 });
    const graph = buildGraph({ ...data, sessions: states.map((state) => ({ ...own, id: state, state })), remotes: states.flatMap((state) => [remote(state, false), remote(state, true)]) }, 0);
    for (const state of states) {
        const [here, there, away] = [state, `d/${state}false`, `d/${state}true`].map((id) => graph.byId.get(id));
        assert.deepEqual([there?.state, there?.content.glyph, there?.content.eyebrow, there?.remote], [here?.state, here?.content.glyph, here?.content.eyebrow, 'here'], state);
        assert.deepEqual([here?.content.device, there?.content.device, away?.content.device], [undefined, 'Laptop', 'Laptop']);
        assert.deepEqual([away?.state, away?.content.eyebrow, away?.remote], ['paused', 'nicht verbunden', 'away'], state);
    }
});

test('No look takes the color of its state from the edge of a card', () => {
    const themes = readFileSync(new URL('../src/renderer/styles/themes.css', import.meta.url), 'utf8');
    for (const [rule, selector = ''] of themes.matchAll(/^ *([^{}\n]*\.card\b[^{}\n]*) \{[^}]*\}/gm)) if (/border(-color)?:/.test(rule)) assert.match(selector, /^:where\(&\) \.card$/);
});

test('Pulses: the same course as before in fewer steps, everything else is left alone', () => {
    const fade = (animationName: string, currentTime: number): Fade & { paused: number } => ({ animationName, currentTime, paused: 0, pause() { this.paused++; } });
    const [glyph, dot, loading] = [fade('pulse', 0), fade('pulse', 700), fade('sweep', 5)];
    const pulses = new Pulses();
    assert.equal(pulses.step([glyph, loading], 1000), true);
    assert.equal(pulses.step([glyph, dot, loading], 1066), true);
    assert.equal(pulses.step([glyph, dot, loading], 1133), true);
    assert.deepEqual([glyph.currentTime, dot.currentTime, loading.currentTime], [133, 767, 5]);
    assert.deepEqual([glyph.paused, dot.paused, loading.paused], [1, 1, 0]);
    assert.equal(pulses.step([loading], 1200), false);
});

test('Empty map: the first steps never cover an open session', () => {
    const [session] = sampleData().sessions;
    assert.ok(session);
    const master: OpenTerminal = { id: 't', role: 'master', sessionId: 'm' } as OpenTerminal;
    const none = { projectsAt: 1, projects: [], sessions: [], terminals: [master] };
    assert.equal(isBlank(none), true);
    assert.equal(isBlank({ ...none, projectsAt: 0 }), false);
    assert.equal(isBlank({ ...none, projects: sampleData().projects }), false);
    assert.equal(isBlank({ ...none, sessions: [{ ...session, id: 'm', state: 'busy' }, { ...session, state: 'ended' }] }), true);
    assert.equal(isBlank({ ...none, sessions: [{ ...session, state: 'ready' }] }), false);
});

test('All four views fit on every screen without cards covering each other', () => {
    const graph = buildGraph(sampleData(), 0);
    for (const size of [{ width: 900, height: 700 }, { width: 1512, height: 860 }, { width: 3440, height: 1354 }]) {
        for (const layout of ['map', 'orbit', 'matrix', 'table'] as const) {
            const { targets } = arrange(graph, { ...getOptions(), layout }, size);
            const shown = [...targets.values()].filter((target) => !target.parent).map((target) => target.rect);
            assert.ok(shown.length > 5, `${layout} ${size.width}: nur ${shown.length} Karten`);
            for (const [index, a] of shown.entries()) {
                assert.ok(a.x >= 0 && a.x + a.w <= size.width && a.y >= 0 && (layout === 'table' || a.y + a.h <= size.height), `${layout} ${size.width}: Karte außerhalb`);
                for (const b of shown.slice(index + 1)) assert.ok(!overlap(a, b), `${layout} ${size.width}: cards overlap`);
            }
        }
    }
});

test('Narrow screen: the map stays wide, can be panned and stays in view', () => {
    const size = { width: 1512, height: 806 };
    const camera = new MapCamera();
    camera.size = size;
    camera.world = worldSize({ layout: 'map' }, size);
    assert.ok(camera.world.width > 2600);
    assert.deepEqual(worldSize({ layout: 'table' }, size), size);
    assert.deepEqual(worldSize({ layout: 'map' }, { width: 3440, height: 1300 }), { width: 3440, height: 1300 });
    camera.spot = camera.home;
    assert.equal(camera.spot.x, 756);
    camera.slide(-500);
    assert.equal(camera.spot.x, 756);
    camera.slide(9000);
    assert.equal(camera.spot.x, camera.world.width - 756);
    camera.rest();
    assert.equal(camera.home.x, camera.spot.x);
    assert.ok(camera.homeFor({ x: 40, y: 0, w: 500, h: 200 }).x <= 796);
    camera.size = { width: 1300, height: 806 };
    camera.toStart();
    assert.equal(camera.home.x, 650);
    camera.spot = camera.inside({ x: 100, y: 0, z: camera.widest });
    assert.deepEqual([camera.spot.x, camera.spot.y], [camera.world.width / 2, 403]);
});

test('Zoom: stops anywhere, there and back is the same way, out leads exactly to the overview', () => {
    const camera = new MapCamera();
    camera.size = camera.world = { width: 1512, height: 806 };
    camera.spot = camera.home;
    const card = { x: 1200, y: 600, w: 150, h: 60 };
    const full = camera.fitting(card, 1);
    const settle = () => {
        for (let frame = 0; frame < 400 && camera.goal; frame++) camera.fly(1 / 60, false);
        assert.equal(camera.goal, undefined);
    };
    for (const share of [0.45, 0.7, 0.98]) {
        camera.follow(camera.towards(full, full.z * share), 'karte');
        settle();
        assert.ok(Math.abs(camera.shareOf(card) - share) < 1e-9, `${share}`);
        assert.equal(camera.arriving, undefined);
    }
    const middle = camera.spot;
    camera.follow(camera.towards(camera.home, 2));
    camera.follow(camera.towards(full, middle.z));
    settle();
    assert.ok(Math.hypot(camera.spot.x - middle.x, camera.spot.y - middle.y) < 1e-6);
    camera.follow(camera.towards(camera.home, 1));
    settle();
    assert.deepEqual(camera.spot, camera.home);
});

test('Sounds: open, close, forward and back sound different, everything else stays silent', () => {
    const none = { view: null, beside: null, trail: [], overlay: null, isMasterOpen: false, isGitHubOpen: false, arePadsOpen: false };
    const project = { kind: 'project' as const, id: '/a' };
    const note = { kind: 'note' as const, id: '/n' };
    const session = { kind: 'session' as const, id: 's' };
    const inProject = { ...none, view: project };
    const inNote = { ...none, view: note, trail: [project] };
    assert.deepEqual([cueFor(none, none), cueFor(none, inProject), cueFor(inProject, none)], [undefined, 'open', 'close']);
    assert.deepEqual([cueFor(inProject, inNote), cueFor(inNote, inProject), cueFor(inProject, { ...none, view: session })], ['navForward', 'navBack', 'navSwitch']);
    assert.deepEqual([cueFor(none, { ...none, isMasterOpen: true }), cueFor({ ...none, overlay: 'settings' as const }, none)], ['open', 'close']);
});

test('Table: first whoever needs something, then what is open, ended last, however it is sorted', () => {
    const data = sampleData();
    const states = { s3: 'busy', s5: 'paused', s7: 'ready' } as const;
    const sessions = data.sessions.map((session) => ({ ...session, state: states[session.id as keyof typeof states] ?? session.state }));
    const graph = buildGraph({ ...data, sessions }, 0);
    for (const sort of ['recent', 'name', 'tools'] as const) {
        const { targets } = arrange(graph, { ...getOptions(), layout: 'table', table: 'session', sort }, { width: 1512, height: 860 });
        const order = [...targets].sort(([, a], [, b]) => (a.row ?? 0) - (b.row ?? 0)).map(([id]) => graph.byId.get(id)?.state ?? '');
        const lastWaiting = order.lastIndexOf('done');
        const firstEnded = order.indexOf('ended');
        assert.equal(firstEnded - lastWaiting, 4, sort);
        assert.deepEqual(order.slice(lastWaiting + 1, firstEnded).toSorted(), ['busy', 'paused', 'ready'], sort);
    }
});

test('Map: first whoever needs something, then the other open ones, then ended ones', () => {
    const data = sampleData();
    const states = { s2: 'asks', s110: 'busy', s60: 'paused' } as const;
    const sessions = data.sessions.map((session) => ({ ...session, state: states[session.id as keyof typeof states] ?? ('ended' as const) }));
    const graph = buildGraph({ ...data, sessions }, 0);
    const { targets } = arrange(graph, { ...getOptions(), layout: 'map' }, { width: 1512, height: 806 });
    const order = [...targets.keys()].flatMap((id) => (graph.byId.get(id)?.kind === 'session' ? [id] : []));
    assert.deepEqual(order.slice(0, 4), ['s2', 's110', 's60', 's119']);
    const [asks, busy, ended] = ['s2', 's110', 's119'].map((id) => targets.get(id)?.rect);
    assert.ok(asks && busy && ended && (asks.y < busy.y || asks.x < busy.x) && asks.h > ended.h);
});

test('Grid: what is waiting is at the top of its column; the filter works everywhere', () => {
    const graph = buildGraph(sampleData(), 0);
    const size = { width: 3440, height: 1354 };
    const { targets } = arrange(graph, { ...getOptions(), layout: 'matrix' }, size);
    const first = [...targets].filter(([, target]) => target.row === 0).map(([id]) => graph.byId.get(id)?.state);
    assert.ok(first.length > 3 && first.every((state) => state === 'done'));
    assert.equal(arrange(graph, { ...getOptions(), layout: 'table', filter: 'session 119' }, size).targets.size, 1);
    const data = sampleData();
    const [one, two] = data.sessions;
    assert.ok(one && two);
    data.sessions = [{ ...one, state: 'ended' }, { ...two, state: 'ended' }, ...data.sessions.slice(2)];
    const open = buildGraph(data, 0, { hideEnded: true, keep: two.id });
    assert.equal(open.byId.has(one.id), false);
    assert.equal(open.byId.has(two.id), true);
});

test('Lens: the card in view grows, its neighbors make room', () => {
    const body = (id: string, x: number): Body => ({ id, base: { x, y: 300, w: 100, h: 40 }, bloom: { w: 300, h: 260 }, attention: 0, w: 100, h: 40, dx: 0, dy: 0 });
    const bodies = [body('a', 400), body('b', 520), body('c', 280)];
    const goals = attentionGoals(bodies, { x: 450, y: 320, radius: 170, strength: 1 }, 'a');
    assert.equal(goals[0], 1);
    assert.ok((goals[1] ?? 1) < 0.6);
    const focused = bodies[0];
    assert.ok(focused);
    Object.assign(focused, { attention: 1, w: 300, h: 260 });
    for (let step = 0; step < 200; step++) part(bodies, focused, { width: 1000, height: 700 }, 0.3);
    const rects = bodies.map(screenRect);
    assert.ok(rects[0] && rects[1] && rects[2] && !overlap(rects[0], rects[1]) && !overlap(rects[0], rects[2]));
});

test('Code colors: blocks span lines, deleted lines don’t color new ones', () => {
    const lines = parsePatch('@@ -1,3 +1,4 @@\n-/* alt\n+const a = "x"; // hallo\n+/* neu\n+noch */ return 5;');
    const kinds = highlight(lines, 'a.ts').map((tokens) => tokens.filter(({ kind }) => kind !== 'plain').map(({ kind, text }) => `${kind}:${text}`));
    assert.deepEqual(kinds[1], ['comment:/* alt']);
    assert.deepEqual(kinds[2], ['keyword:const', 'string:"x"', 'comment:// hallo']);
    assert.deepEqual(kinds[4], ['comment:noch */', 'keyword:return', 'number:5']);
    for (const [index, line] of lines.entries()) for (const path of ['a.tsx', 'b.css', 'c.py', 'd.sh', 'e.yml', 'f.html', 'g.md', 'h.unbekannt']) assert.equal(highlight(lines, path)[index]?.map(({ text }) => text).join(''), line.text);
    const split = splitAt([{ kind: 'keyword', text: 'const' }, { kind: 'plain', text: ' ab' }], [3, 7]);
    assert.deepEqual(split.map(({ text, isChanged }) => [text, isChanged]), [['con', false], ['st', true], [' a', true], ['b', false]]);
});

test('What was marked on a page is checked and shortened', () => {
    assert.equal(readMarked({ rect: { x: 1, y: 'böse', width: 2, height: 3 } }), undefined);
    const marked = readMarked({ rect: { x: 1, y: 2, width: 3, height: 4 }, elements: ['<button>.x', 7], components: ['Knopf'], text: 'a\n\nb'.repeat(400) });
    assert.ok(marked);
    assert.deepEqual(marked.elements, ['<button>.x']);
    assert.equal(marked.text.length, 300);
    assert.match(markedText('Größer machen', 'http://localhost:1/', marked, '/tmp/a.png'), /^Größer machen\n[\s\S]*Bauteil: Knopf[\s\S]*a\.png$/);
});

const pull = { repo: 'a/b', number: 1, title: 'x', url: 'u1', branch: 'z', author: 'ich', isDraft: false, checks: 'failed' as const, checkCount: { green: 0, all: 1 }, review: 'open' as const, openThreads: 2, isMine: true, wantsReview: false, hasConflict: false, labels: [], comments: 0, additions: 0, deletions: 0, files: 0, createdAt: 0, updatedAt: 0 };

test('What is waiting: sessions before PRs, other people’s PRs only if a review is requested', () => {
    const data = sampleData();
    const github = { ...data.github, pulls: [pull, { ...pull, url: 'u2', isMine: false }, { ...pull, url: 'u3', checks: 'ok' as const, openThreads: 0 }] };
    const terminals = [{ id: 't', kind: 'claude' as const, cwd: '/', title: '', sessionId: 's11', running: true }];
    const items = waitingItems({ ...data, terminals, github });
    assert.deepEqual(items.map(({ key }) => key), ['t', 'u1']);
    assert.equal(items[1]?.reason, 'Checks rot, 2 offene Kommentare');
});

test('Waiting for you: sessions of a connected device count too, between the own ones and GitHub', () => {
    const data = sampleData();
    const [own] = data.sessions;
    assert.ok(own);
    const remote = (id: string, state: SessionSummary['state'], isAway = false) => ({ ...own, id, state, key: `d/${id}`, deviceId: 'd', deviceName: 'Laptop', isAway, project: '', folder: '', github: '', workers: 0, lastStep: 'Welche Farbe?' });
    const remotes = [remote('asks', 'asks'), remote('done', 'done'), remote('busy', 'busy'), remote('ready', 'ready'), remote('away', 'asks', true)];
    const terminals = [{ id: 't', kind: 'claude' as const, cwd: '/', title: '', sessionId: 's11', running: true }];
    const items = waitingItems({ ...data, remotes, terminals, github: { ...data.github, pulls: [pull] } });
    assert.deepEqual(items.map(({ key }) => key), ['t', 'd/asks', 'd/done', 'u1']);
    assert.equal(waitingAmount({ sessions: [{ ...own, state: 'asks' }, { ...own, state: 'busy' }], remotes }), 3);
    assert.deepEqual(items.slice(1, 3).map(({ reason, view }) => [reason, view]), [['Laptop, Fragt: Welche Farbe?', { kind: 'remote', id: 'd/asks' }], ['Laptop, Fertig', { kind: 'remote', id: 'd/done' }]]);
});

test('Usage only counts the last seven days', () => {
    const [one, two] = sampleData().sessions;
    assert.ok(one && two);
    const shares = usageShares([{ ...one, usage: { '2026-12-23': 30, '2026-12-01': 900 } }, { ...two, usage: { '2026-12-20': 10 } }], Date.parse('2026-12-23T12:00:00'));
    assert.deepEqual(shares.map(({ share }) => share), [75, 25]);
});

test('Console: the server of the shown page is in front, foreign ones are missing', () => {
    const shell = (pid: number, sessionId: string, ports: number[]) => ({ pid, sessionId, label: `s${pid}`, command: '', startedAt: 0, ports, output: '/x' });
    const service = (port: number, repo: string) => ({ port, pid: 1, command: '', cwd: '', repo, title: '', isPage: true, isDev: true });
    const data = { shells: [shell(1, 'ich', []), shell(2, 'andere', [3000]), shell(3, 'andere', [4000])], terminals: [{ id: 't', kind: 'shell' as const, cwd: '/a', project: '/a', title: 'a: pnpm dev', running: true }], services: [service(3000, '/a'), service(4000, '/b')] };
    assert.deepEqual(consoleSources(data, { repos: ['/a'], sessionId: 'ich', port: 3000 }).map(({ id }) => id), ['2', '1', 't']);
});

test('Hands: grabbing with a gap, trembling does not count, mirrored onto the window', () => {
    const pinch = new Pinch();
    assert.deepEqual([0.4, 0.4, 0.6, 0.6, 0.7, 0.7].map((ratio) => pinch.next(ratio)), [undefined, 'down', undefined, undefined, undefined, 'up']);
    const caliper = new Caliper();
    assert.deepEqual([0.5, 0.505, 0.495].map((open) => caliper.next(open)), [0, 0, 0]);
    assert.ok(caliper.next(0.8) > 0.25);
    const near0 = ({ x, y }: { x: number; y: number }) => [Math.round(x), Math.round(y)];
    assert.deepEqual(near0(toWindow({ x: 0.82, y: 0.2 }, { width: 5120, height: 1400 })), [0, 0]);
    assert.deepEqual(near0(toWindow({ x: 0.18, y: 0.72 }, { width: 5120, height: 1400 })), [5120, 1400]);
    const smoother = new Smoother(3, 0.007);
    smoother.next(0, 0);
    const near = smoother.next(16, 10);
    assert.ok(near > 0 && near < 10);
    const flat = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
    assert.equal(openness(flat), 0);
});

test('Hands: left and right, even if the model gives both the same name', () => {
    const hand = (x: number, label: string, score: number) => ({ points: Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0 })), label, score });
    const [one, two] = [hand(0.2, 'Left', 0.9), hand(0.8, 'Right', 0.9)];
    assert.equal(assignHands([one, two]).right, one);
    assert.equal(assignHands([two]).left, two);
    const same = hand(0.8, 'Left', 0.88);
    assert.equal(assignHands([one, same]).left, same);
});

test('Camera: remembered id before the name, otherwise the one from macOS', () => {
    const cameras = [{ id: 'a', name: 'MacBook' }, { id: 'b', name: 'Studio Display' }];
    assert.equal(pickCamera(cameras, null), undefined);
    assert.equal(pickCamera(cameras, JSON.stringify({ id: 'b', name: 'MacBook' }))?.id, 'b');
    assert.equal(pickCamera(cameras, JSON.stringify({ id: 'alt', name: 'Studio Display' }))?.id, 'b');
    assert.equal(pickCamera(cameras, JSON.stringify({ id: 'weg', name: 'weg' })), undefined);
});

test('Zoom only grips with curled fingers and lets go at once', () => {
    const hand = (tip: number) => Array.from({ length: 21 }, (_, index) => ({ x: 0, y: [9, 13, 17].includes(index) ? 100 : [12, 16, 20].includes(index) ? tip : 0, z: 0 }));
    assert.equal(reach(hand(190)), 1.9);
    assert.equal(reach(hand(100)), 1);
    const clutch = new Clutch();
    assert.deepEqual([[0, 1.9], [20, 1.1], [120, 1.1], [220, 1.1], [240, 1.45], [260, 1.7], [280, 1.1], [300, 1.9], [500, 1.45]].map(([now = 0, reached = 0]) => clutch.next(now, reached)), [false, false, false, true, true, false, false, false, false]);
});

test('GitHub is in every view and hangs on its project', () => {
    const data = sampleData();
    data.projects = data.projects.map((project) => (project.path === '/p/3' ? { ...project, github: 'a/b' } : project));
    const issue = (number: number) => ({ repo: 'a/b', number, title: `Aufgabe ${number}`, url: `https://github.com/a/b/issues/${number}`, labels: [{ name: 'bug', color: '#ff0000' }], author: 'ich', milestone: '', comments: 0, createdAt: 1, isMine: false, updatedAt: 1e6 + number });
    const pull = { repo: 'a/b', number: 99, title: 'Umbau', url: 'https://github.com/a/b/pull/99', branch: 'x', author: 'ich', isDraft: false, checks: 'failed' as const, checkCount: { green: 0, all: 1 }, review: 'open' as const, openThreads: 0, isMine: true, wantsReview: false, hasConflict: false, labels: [], comments: 0, additions: 1, deletions: 0, files: 1, createdAt: 1, updatedAt: 5 };
    data.github = { ...data.github, pulls: [pull], issues: Array.from({ length: 40 }, (_, index) => issue(index + 1)) } as typeof data.github;
    const graph = buildGraph(data, 0);
    assert.ok(graph.neighbors.get(pull.url)?.has('/p/3'));
    assert.equal(graph.byId.get(pull.url)?.state, 'asks');
    for (const size of [{ width: 900, height: 700 }, { width: 1512, height: 860 }, { width: 5120, height: 1354 }]) {
        for (const layout of ['map', 'orbit', 'matrix', 'table'] as const) {
            const { targets } = arrange(graph, { ...getOptions(), layout, hub: '/p/3', table: 'task' }, size);
            const tasks = [...targets.keys()].filter((id) => graph.byId.get(id)?.kind === 'task');
            // The map only shows what needs you, everything else is in the GitHub window.
            assert.ok(layout === 'map' ? tasks.length === 1 : tasks.length > 2, `${layout} ${size.width}: ${tasks.length} tasks`);
            if (layout !== 'orbit') assert.ok(targets.has(pull.url), `${layout} ${size.width}: the PR is missing`);
            const shown = [...targets.values()].filter((target) => !target.parent).map((target) => target.rect);
            for (const [index, a] of shown.entries()) for (const b of shown.slice(index + 1)) assert.ok(!overlap(a, b), `${layout} ${size.width}: cards overlap`);
        }
    }
    assert.equal([...buildGraph(data, 0, { hideTasks: true }).byId.values()].some((node) => node.kind === 'task'), false);
});

test('Widgets lie on the map as cards, in the other views they don’t', () => {
    const tools = ['servers', 'prompts', 'music', 'usage', 'system', 'today'].map((id) => ({ id: `widget:${id}`, title: id }));
    const graph = buildGraph(sampleData(), 0, { tools });
    for (const size of [{ width: 900, height: 700 }, { width: 1512, height: 860 }, { width: 5120, height: 1354 }]) {
        const { targets, labels } = arrange(graph, { ...getOptions(), layout: 'map' }, size);
        assert.ok(tools.every(({ id }) => targets.has(id)));
        assert.ok(labels.some((label) => label.text === 'Widgets'));
        const shown = [...targets.values()].filter((target) => !target.parent).map((target) => target.rect);
        for (const [index, a] of shown.entries()) {
            assert.ok(a.x >= 0 && a.x + a.w <= size.width && a.y + a.h <= size.height);
            for (const b of shown.slice(index + 1)) assert.ok(!overlap(a, b), `${size.width}: cards overlap`);
        }
        for (const layout of ['orbit', 'matrix', 'table'] as const) assert.ok(tools.every(({ id }) => !arrange(graph, { ...getOptions(), layout }, size).targets.has(id)), layout);
    }
    assert.ok(toolGrid([0.75, 1, 1.25, 1, 1.2, 0.75].map((weight) => ({ weight })), { x: 0, y: 0, w: 1250, h: 1200 }).every((rect) => rect.w > 300 && rect.h > 380));
});

test('Mouse wheel: Ctrl always zooms, without a key a movement stays what it was', () => {
    const wheel = new WheelGesture();
    const plain = (isOverList: boolean) => ({ hasKey: false, isOverList });
    assert.equal(wheel.next(0, plain(true)), 'scroll');
    assert.equal(wheel.next(100, plain(false)), 'scroll');
    assert.equal(wheel.next(150, { hasKey: true, isOverList: true }), 'zoom');
    assert.equal(wheel.next(250, plain(true)), 'zoom');
    assert.equal(wheel.next(600, plain(true)), 'scroll');
    assert.equal(zoomDelta({ deltaY: 240, ctrlKey: true, isTrusted: true }), 25);
    assert.equal(zoomDelta({ deltaY: -3, ctrlKey: true, isTrusted: true }), -3);
    assert.equal(zoomDelta({ deltaY: 240, ctrlKey: true, isTrusted: false }), 240);
});

test('Sorting lists: days, templates and roadmap', () => {
    const day = (name: string, commits: number, sessions: number) => ({ path: name, name, commits: Array.from({ length: commits }, () => 'x'), sessions: Array.from({ length: sessions }, (_, index) => ({ id: String(index), title: '' })) });
    const days = [day('b', 1, 5), day('a', 1, 0), day('c', 9, 1)];
    assert.deepEqual((['commits', 'sessions', 'name'] as const).map((sort) => sortDays(days, sort).map(({ name }) => name).join('')), ['cab', 'bca', 'abc']);
    const prompt = (key: string) => ({ key, title: key, note: '', text: '' });
    const names = (sort: 'name' | 'used') => sortPrompts([prompt('z')], [prompt('/b'), prompt('/a')], sort, { '/b': 5 }).map(({ key }) => key);
    assert.deepEqual(names('name'), ['z', '/a', '/b']);
    assert.deepEqual(names('used'), ['/b', 'z', '/a']);
    const tasks = [{ repo: 'x/b', number: 1 }, { repo: 'y/a', number: 2 }, { repo: 'x/b', number: 3 }];
    assert.deepEqual((['important', 'updated', 'newest', 'repo'] as const).map((order) => sortBoardItems(tasks, order).map(({ number }) => number).join('')), ['123', '123', '321', '231']);
});

test('What counts right now is large at the top, the rest as rows below', () => {
    const area = { x: 0, y: 0, w: 600, h: 900 };
    for (const [main, rest] of [[0, 18], [3, 15], [3, 0], [12, 40]] as const) {
        const rects = focusGrid(main, rest, area, { card: 290, line: 210 });
        assert.equal(rects.length, main + rest);
        for (const [index, a] of rects.entries()) {
            assert.ok(a.h > 0 && a.x + a.w <= area.w && a.y + a.h <= area.h, `${main}/${rest}`);
            for (const b of rects.slice(index + 1)) assert.ok(!overlap(a, b), `${main}/${rest}: overlaps`);
        }
        const [first, last] = [rects[0], rects.at(-1)];
        if (main && rest && first && last) assert.ok(first.h > last.h * 2 && first.y < last.y);
    }
});

test('Widgets only swap their place', () => {
    const widgets = (['clock', 'status', 'status', 'music'] as const).map(newWidget);
    const [clock, first, second, music] = widgets;
    assert.ok(clock && first && second && music);
    assert.notEqual(first.id, second.id);
    assert.deepEqual(swapWidgets(widgets, clock.id, second.id), [second, first, clock, music]);
    assert.equal(swapWidgets(widgets, clock.id, 'weg'), widgets);
    assert.deepEqual(newWidget('timer').config, { focus: 25, pause: 5, station: '', macFocus: false });
});

test('Blocks: unknown ones are dropped, known ones stay', () => {
    const value = { ...newBlock('value'), label: 'Umsatz', url: 'https://x.de', path: 'a.b' };
    assert.deepEqual(readBlocks([value, { id: 'x', type: 'böse' }, 7, { type: 'text' }]), [value]);
});

test('Focus timer: the break comes by itself, work only on a click', () => {
    const plan = { focus: 25, pause: 5 };
    const start = new Date('2026-12-23T10:00:00').getTime();
    const running = { ...freshTimer(plan, start), endsAt: start + 25 * 60_000 };
    assert.equal(advance(running, plan, start + 60_000), running);
    assert.equal(remaining(running, start + 60_000), 24 * 60_000);
    const pause = advance(running, plan, running.endsAt);
    assert.deepEqual([pause.phase, pause.rounds, remaining(pause, running.endsAt)], ['pause', 1, 5 * 60_000]);
    const next = advance(pause, plan, pause.endsAt);
    assert.deepEqual([next.phase, next.endsAt, next.left, next.rounds], ['focus', 0, 25 * 60_000, 1]);
});

test('Countdown counts calendar days', () => {
    const late = new Date('2026-12-23T23:50:00').getTime();
    assert.deepEqual(['2026-12-23', '2026-12-24', '2027-05-15', '2026-12-20', 'bald'].map((date) => daysUntil(date, late)), [0, 1, 143, -3, undefined]);
});

test('Builds: the latest run per workflow counts', () => {
    const build = (id: number, name: string, state: GitHubBuild['state']): GitHubBuild => ({ repo: 'a/b', id, name, title: '', branch: 'main', state, startedAt: id, updatedAt: 1000, url: '' });
    const builds = [build(1, 'Test', 'failed'), build(2, 'Test', 'ok'), build(3, 'Lint', 'ok')];
    assert.deepEqual(latestBuilds(builds).map(({ id }) => id), [3, 2]);
    assert.equal(buildState(builds, 'a/b', 2000), 'ok');
    assert.equal(buildState([...builds, build(4, 'Lint', 'failed')], 'a/b', 2000), 'failed');
    assert.equal(buildState([...builds, build(4, 'Lint', 'failed'), build(5, 'Neu', 'running')], 'a/b', 2000), 'running');
    assert.equal(buildState(builds, 'x/y', 2000), undefined);
    assert.equal(buildState(builds, 'a/b', 9e9), undefined);
});

test('History of a number: at most one point every five minutes', () => {
    const minute = 60_000;
    const points = [0, 1, 6, 7, 12].reduce((all, at) => addPoint(all, { at: at * minute, value: at }), [] as { at: number; value: number }[]);
    assert.deepEqual(points.map(({ value }) => value), [1, 7, 12]);
    assert.equal(sparkline([{ at: 0, value: 1 }, { at: 1, value: 3 }]), '0.0,96.0 100.0,4.0');
});

test('Histories: usage per day and load', () => {
    const [one] = sampleData().sessions;
    assert.ok(one);
    const now = new Date('2026-12-23T12:00:00').getTime();
    const days = usageDays([{ ...one, usage: { '2026-12-23': 30, '2026-12-20': 10, '2026-12-01': 99 } }], now);
    assert.deepEqual(days.map(({ share }) => Math.round(share * 100)), [0, 0, 0, 33, 0, 0, 100]);
    assert.match(days[6]?.title ?? '', /75 % der Woche/);
    assert.equal(linePoints([{ at: 0, cpu: 25, memory: 50 }, { at: SPAN, cpu: 200, memory: 0 }], 'cpu', SPAN), '0.0,75.0 100.0,0.0');
});

test('Project colors stay, even if projects are added or go away', () => {
    const project = (path: string, lastCommitAt: number) => ({ path, lastCommitAt });
    const first = assignSeats({}, Array.from({ length: 10 }, (_, index) => project(`/p/${index}`, index)));
    assert.equal(new Set(Array.from({ length: 8 }, (_, index) => first[`/p/${index + 2}`])).size, 8);
    const later = assignSeats(first, [project('/p/9', 9), project('/a/neu', 99)]);
    assert.ok(Object.entries(first).every(([path, color]) => later[path] === color));
    assert.ok(later['/a/neu']);
});

test('Services: only its own projects and what it started belong to a session, the start folder alone makes nothing its own', () => {
    const service = (port: number, repo: string) => ({ port, repo }) as Service;
    const shell = (sessionId: string, ports: number[]) => ({ sessionId, ports }) as BackgroundShell;
    const services = [service(1, '/dev/a'), service(2, '/dev/b'), service(3, '/dev'), service(4, '/x'), service(5, '/y')];
    const split = (repos: string[]) => splitServices(services, [shell('ich', [4]), shell('andere', [5])], { repos, workspace: '/dev', sessionId: 'ich' }).own.map(({ port }) => port);
    assert.deepEqual(split(['/dev/a', '/dev']), [1, 4]);
    assert.deepEqual(split(['/dev/a', '/dev/b', '/dev']), [1, 2, 4]);
    assert.deepEqual(split(['/dev']), [3, 4]);
    assert.deepEqual(ownRepos(['/dev'], '/dev'), ['/dev']);
});

test('Simulator without a name: its own, then a free one, never that of another', () => {
    const device = (udid: string) => ({ udid, name: udid, system: '', state: 'on' as const });
    const [a, b] = [device('a'), device('b')];
    const page = (terminalId: string, udid: string) => ({ terminalId, url: `simulator://${udid}` });
    assert.equal(pickSimulator([a, b], [page('andere', 'a')], 'ich')?.udid, 'b');
    assert.equal(pickSimulator([a, b], [page('andere', 'b'), page('ich', 'b')], 'ich')?.udid, 'b');
    assert.equal(pickSimulator([a], [page('andere', 'a')], 'ich'), undefined);
    assert.equal(pickSimulator([a], [], 'ich')?.udid, 'a');
});

test('Bar at the Claude window: time left, levels and an expired cache', () => {
    const [minute, hour] = [60_000, 3_600_000];
    assert.deepEqual([20_000, 59 * minute, 4 * hour + 32 * minute, 28 * hour, 150 * hour].map(shortTimeLeft), ['1 Min.', '59 Min.', '4 Std. 32', '1 Tag 4 Std.', '6 Tage']);
    assert.deepEqual([59.4, 59.6, 79.4, 80].map(level), ['low', 'middle', 'middle', 'high']);
    assert.equal(cacheLeft({ isWarm: true, expiresAt: 41 * minute }, 0), '41 Min.');
    assert.equal(cacheLeft({ isWarm: true, expiresAt: 41 * minute }, 41 * minute), 'abgelaufen');
    assert.equal(cacheLeft({ isWarm: false, expiresAt: 41 * minute }, 0), 'abgelaufen');
    assert.equal(current({ used: 5, resetsAt: 10 }, 11), undefined);
    assert.equal(current({ used: 5, resetsAt: 0 }, 11)?.used, 5);
});

test('Team: silent after ten minutes, share of the usage, notes at the lead', () => {
    const now = 100 * 60_000;
    const entry = (id: string, state: SessionSummary['state'], minutes: number, weight: number, lead?: string) => ({ id, title: id, state, startedAt: 0, updatedAt: now - minutes * 60_000, usage: { '2026-12-24': weight }, ...(lead ? { lead } : {}) }) as unknown as SessionSummary;
    const sessions = [entry('solo', 'busy', 30, 5), entry('ruhig', 'ready', 0, 5), entry('r1', 'ready', 50, 5, 'ruhig'), entry('lead', 'busy', 0, 50), entry('c', 'ended', 40, 10, 'lead'), entry('b', 'busy', 11, 10, 'lead'), entry('a', 'busy', 1, 30, 'lead')];
    const all = teams(sessions);
    assert.deepEqual(all.map(({ lead, workers }) => [lead.id, workers.map(({ id }) => id)]), [['lead', ['a', 'b', 'c']], ['ruhig', ['r1']]]);
    const [team] = all;
    assert.ok(team);
    assert.deepEqual(team.workers.map((worker) => isStuck(worker, now)), [false, true, false]);
    assert.equal(isStuck(sessions[0]!, now), false);
    assert.deepEqual(team.workers.map((worker) => workerText(worker, now)), ['arbeitet', 'still seit 11 min', 'fertig']);
    assert.deepEqual(team.workers.map((worker) => usageInTeam(worker, team)), [30, 10, 10]);
    assert.deepEqual(teamChips(team.workers, now).map(({ name }) => name), ['1 Worker still', '1 Worker arbeitet', '1 Worker fertig']);
    assert.deepEqual(teamChips([...team.workers, entry('w', 'ready', 1, 1, 'lead'), entry('f', 'asks', 1, 1, 'lead')], now).map(({ name }) => name), ['1 Worker still', '2 Worker warten', '1 Worker arbeitet', '1 Worker fertig']);
});

test('Card of a session with workers: the state once, the workers as labels, most urgent first', () => {
    const data = sampleData();
    const [own] = data.sessions;
    assert.ok(own);
    const now = 100 * 60_000;
    const worker = (id: string, state: SessionSummary['state'], minutes: number) => ({ ...own, id, state, lead: own.id, updatedAt: now - minutes * 60_000 });
    const lead = { ...own, state: 'busy' as const, updatedAt: now };
    const { content } = buildGraph({ ...data, orders: [], sessions: [lead, worker('a', 'busy', 1), worker('b', 'busy', 11), worker('c', 'asks', 1)] }, now).byId.get(own.id) ?? {};
    assert.equal(content?.eyebrow, 'arbeitet');
    assert.deepEqual(content?.chips.map(({ name }) => name), ['1 Worker still', '1 Worker wartet', '1 Worker arbeitet']);
    assert.deepEqual(content?.team, content?.chips);
    assert.equal(buildGraph({ ...data, orders: [], sessions: [lead] }, now).byId.get(own.id)?.content.team, undefined);
});

test('Map: workers are right behind their session', () => {
    const node = (id: string, state: SessionSummary['state'], lead?: string) => ({ id, state, ...(lead ? { lead } : {}) }) as unknown as MapNode;
    const order = openFirst([node('w1', 'busy', 'a'), node('ohne', 'busy', 'fehlt'), node('alt', 'ended'), node('a', 'ready'), node('w2', 'ended', 'a'), node('fragt', 'asks')]);
    assert.deepEqual(order.map(({ id }) => id), ['fragt', 'ohne', 'a', 'w1', 'w2', 'alt']);
});

test('Project: issue from the name, session in the folder, what is live', () => {
    const issues = [{ repo: 'kim/laden', number: 42, title: 'Gutscheine' }, { repo: 'kim/lager', number: 7, title: 'Regal' }] as GitHubIssue[];
    assert.deepEqual(issueIn('#42 Gutsch', issues, 'kim/laden'), { kind: 'issue', repo: 'kim/laden', number: 42, title: 'Gutscheine' });
    assert.deepEqual([issueIn('#7', issues, 'kim/laden'), issueIn('version-42', issues, 'kim/laden')], [undefined, undefined]);
    const session = (id: string, state: string, repos: string[]) => ({ id, state, repos }) as unknown as SessionSummary;
    const sessions = [session('alt', 'ended', ['/a']), session('eins', 'busy', ['/a']), session('zwei', 'ready', ['/a', '/b'])];
    assert.equal(sessionIn('/a', sessions, new Map())?.id, 'eins');
    assert.equal(sessionIn('/b', sessions, new Map([['zwei', '/b']]))?.id, 'zwei');
    const deploy = (kind: string, name: string, at: number, state = 'ok') => ({ repo: 'kim/laden', kind, name, at, state }) as GitHubDeploy;
    assert.equal(liveNow([deploy('deploy', 'production', 9), deploy('release', '1.2', 5), deploy('release', '1.3', 7, 'failed')], 'kim/laden')?.name, '1.2');
    assert.equal(liveNow([deploy('deploy', 'production', 9)], '')?.name, undefined);
});

test('Map: the master is not among the sessions, its workers are', () => {
    const data = sampleData();
    const [first] = data.sessions;
    assert.ok(first);
    const session = (id: string, more = {}) => ({ ...first, id, ...more });
    const graph = buildGraph({ ...data, sessions: [session('m', { state: 'ready' }), session('w', { lead: 'm', state: 'busy' }), session('s', { state: 'ready' })], terminals: [{ id: 'tm', kind: 'claude', cwd: '/', title: '', sessionId: 'm', role: 'master', running: true }] }, 0);
    assert.deepEqual(graph.nodes.filter((node) => node.kind === 'session').map((node) => node.id), ['w', 's']);
});


test('Map without knowledge: no notes', () => {
    const data = sampleData();
    const kinds = (hideNotes: boolean) => new Set(buildGraph(data, 0, { hideNotes }).nodes.map((node) => node.kind));
    assert.deepEqual([kinds(false).has('note'), kinds(true).has('note'), kinds(true).has('folder'), kinds(true).has('project')], [true, false, false, true]);
});

test('Widgets: as tall as their content, with too little space only the long ones give some up', () => {
    assert.deepEqual(fitHeights([90, 200, 300], 1000), [90, 200, 300]);
    assert.deepEqual(fitHeights([900, 90, 700], 690), [300, 90, 300]);
    const rects = toolGrid([90, 195, 300, 1500].map((need) => ({ weight: 1, need })), { x: 0, y: 0, w: 600, h: 900 });
    assert.deepEqual(rects.map(({ h }) => Math.round(h)), [90, 195, 300, 673]);
    assert.deepEqual([rects[2]?.y, rects[3]?.y], [106, 211]);
});

const pullOf = (number: number, more: Partial<GitHubPull> = {}): GitHubPull => ({ repo: 'k/laden', number, title: `PR ${number}`, url: `https://x/pull/${number}`, branch: 'feat/x', author: 'kim', isDraft: false, checks: 'ok', checkCount: { green: 1, all: 1 }, review: 'open', openThreads: 0, isMine: false, wantsReview: false, hasConflict: false, labels: [], comments: 0, additions: 1, deletions: 1, files: 1, createdAt: number, updatedAt: 100 - number, ...more });
const issueOf = (number: number, more: Partial<GitHubIssue> = {}): GitHubIssue => ({ repo: 'k/app', number, title: `Issue ${number}`, url: `https://x/issues/${number}`, labels: [], author: 'kim', milestone: '', comments: 0, createdAt: number, isMine: false, updatedAt: number, ...more });

test('GitHub: four orders, important means waiting PRs, then PRs, then issues', () => {
    const entries = [issueOf(1), issueOf(9), pullOf(5), pullOf(7, { wantsReview: true })];
    const order = (name: 'important' | 'updated' | 'newest' | 'repo') => sortTasks(entries, name).map(({ number }) => number).join('');
    assert.deepEqual([order('important'), order('updated'), order('newest'), order('repo')], ['7591', '5791', '9751', '9175']);
    assert.deepEqual((['all', 'issue', 'pull'] as const).map((filter) => filterTasks(entries, filter).length), [4, 2, 2]);
});

test('GitHub: automatic update PRs are quiet unless their checks are red', () => {
    assert.deepEqual(['dependabot', 'dependabot[bot]', 'renovate', 'kim', 'renovate-fan'].map((author) => isQuietUpdate(pullOf(1, { author }))), [true, true, true, false, false]);
    assert.equal(isQuietUpdate(pullOf(1, { author: 'firma-bot', branch: 'renovate/react-19.x' })), true);
    assert.equal(isQuietUpdate(pullOf(1, { author: 'dependabot', checks: 'failed' })), false);
    assert.equal(isQuietUpdate(issueOf(1, { author: 'renovate' })), false);
});

test('Map: the GitHub column only shows what needs you, below it everything opens', () => {
    const data = sampleData();
    const pulls = [pullOf(5), pullOf(6, { author: 'dependabot' }), pullOf(7, { wantsReview: true }), pullOf(8, { isMine: true, checks: 'failed' })];
    const issues = Array.from({ length: 30 }, (_, index) => issueOf(index + 10));
    const column = (given: Partial<Snapshot['github']>, filter = '') => {
        const graph = buildGraph({ ...data, github: { ...data.github, pulls: [], issues: [], ...given } }, 0, { taskChoice: { order: 'important', filter: 'all', showsUpdates: false } });
        const { labels, targets } = arrange(graph, { ...getOptions(), layout: 'map', filter }, { width: 2560, height: 1300 });
        const rects = graph.nodes.flatMap((node) => (node.kind === 'task' && targets.has(node.id) ? [{ number: node.task?.number, rect: targets.get(node.id)?.rect }] : []));
        return { heading: labels.find(({ action }) => action === 'tasks')?.text, all: labels.find(({ action }) => action === 'github'), numbers: rects.map(({ number }) => number), lowest: Math.max(0, ...rects.map(({ rect }) => (rect ? rect.y + rect.h : 0))) };
    };
    const full = column({ pulls, issues });
    assert.deepEqual([full.heading, full.all?.text, full.numbers], ['GitHub, braucht dich', 'Alle 34 ansehen', [7, 8]]);
    assert.ok(full.all && full.all.y > full.lowest && full.all.y < 700);
    const calm = column({ issues });
    assert.deepEqual([calm.heading, calm.all?.text, calm.numbers], ['GitHub', 'Alle 30 ansehen', []]);
    assert.deepEqual([column({}).heading, column({}).all], [undefined, undefined]);
    assert.deepEqual(column({ pulls, issues }, 'issue 12').numbers, [12]);
    const many = column({ pulls: Array.from({ length: 24 }, (_, index) => pullOf(index + 1, { wantsReview: true })) });
    assert.ok(many.numbers.length === 24 && many.all && many.all.y >= many.lowest && many.all.y < 1300);
});

test('Intro: the beam finds everything before it unfolds, and every card ends exactly in its place', () => {
    const kinds = ['session', 'project', 'task', 'tool'] as const;
    const cards = Array.from({ length: 70 }, (_, index) => ({ id: String(index), kind: kinds[index % 4] ?? 'tool', title: `Karte mit langem Namen ${index}`, rect: { x: index * 20, y: 300, w: 200, h: 90 }, isInView: index < 60, isWaiting: index % 9 === 0, isQuiet: index % 4 === 3 }));
    const center = { x: 756, y: 472 };
    const finds = findsOf(cards, center, 1);
    assert.equal(finds.length, cards.length);
    for (const find of finds) {
        const card = cards.find((entry) => entry.id === find.id);
        assert.ok(card && find.litAt >= BEATS.sweep && find.litAt <= BEATS.sweepEnd && find.goAt > BEATS.sweepEnd);
        const start = stagedAt(find, card, BEATS.sweepEnd, center, 1);
        assert.deepEqual([start.opacity, start.share, Math.round(start.x + start.w / 2 - find.x), Math.round(start.y + start.h / 2 - find.y)], [0, 0, 0, 0]);
        const { x, y, w, h, opacity } = stagedAt(find, card, BEATS.end, center, 1);
        assert.ok(Math.hypot(x - card.rect.x, y - card.rect.y, w - card.rect.w, h - card.rect.h) < 1e-6);
        assert.equal(opacity, card.isInView ? 1 : 0);
        assert.ok(find.goAt + UNFOLD < BEATS.end);
    }
    const tags = finds.flatMap(({ tag }) => tag ?? []);
    assert.ok(tags.length > 0 && tags.length <= 16 && tags.every(({ text }) => text.length <= 24));
    assert.ok(finds.every((find) => !find.isQuiet || !find.tag));
    assert.deepEqual(findsOf([], center, 1), []);
});

test('Intro: every app icon turns into the same letters', () => {
    for (const letter of ['v', 'o', 'r'] as const) assert.equal(new Set(APP_ICONS.map((icon) => letterPath(letter, icon, 1))).size, 1, letter);
    assert.notEqual(letterPath('v', 'mask', 0), letterPath('v', 'mask', 1));
    assert.notEqual(letterPath('o', 'guardian', 0), letterPath('o', 'beam', 0));
    assert.equal(letterPath('v', 'beam', 0), letterPath('v', 'beam', 1));
});

test('Waiting: the open master counts as seen, a closed one does not', () => {
    const terminals = [{ id: 'm', kind: 'claude', role: 'master', sessionId: 'master-session' }, { id: 't', kind: 'claude', sessionId: 'one' }] as OpenTerminal[];
    const sessions = [{ id: 'master-session', terminalId: 'm' }, { id: 'one', terminalId: 't' }, { id: 'two' }] as SessionSummary[];
    const seen = (more: object) => seenSessions({ view: null, beside: null, isMasterOpen: false, data: { sessions, terminals }, ...more });
    assert.deepEqual(seen({}), []);
    assert.deepEqual(seen({ isMasterOpen: true }), ['master-session']);
    assert.deepEqual(seen({ view: { kind: 'terminal', id: 't' }, beside: { kind: 'session', id: 'two' }, isMasterOpen: true }), ['one', 'two', 'master-session']);
    assert.deepEqual(seen({ beside: { kind: 'session', id: 'two' } }), []);
});

test('Intro: the beam waits for sessions, projects and GitHub, but not forever', () => {
    const none = { updatedAt: 0, error: '' };
    const loaded = { ready: true, projectsAt: 1, github: { updatedAt: 1, error: '' } };
    const soon = { inFront: 100, total: 100 };
    assert.equal(mayLook(loaded, soon), true);
    assert.equal(mayLook({ ...loaded, ready: false }, soon), false);
    assert.equal(mayLook({ ...loaded, projectsAt: 0 }, soon), false);
    assert.equal(mayLook({ ...loaded, github: none }, soon), false);
    assert.equal(mayLook({ ...loaded, github: { updatedAt: 0, error: 'offline' } }, soon), true);
    assert.equal(mayLook({ ...loaded, github: none }, { inFront: 9000, total: 9000 }), true);
    assert.equal(mayLook({ ...loaded, projectsAt: 0 }, { inFront: 9000, total: 9000 }), false);
    // While macOS asks for the keychain, the window is not in front.
    assert.equal(mayLook({ ...loaded, github: none }, { inFront: 2000, total: 30_000 }), false);
    assert.equal(mayLook({ ready: false, projectsAt: 0, github: none }, { inFront: 0, total: 61_000 }), true);
});
