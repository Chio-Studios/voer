import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findView, placeOnScreen, readPlaces, resumable, resumeTitle, type Workplace } from '../src/renderer/workplace/places.ts';
import type { OpenTerminal, Project, SessionSummary, Snapshot } from '../src/shared/types.ts';

const session = (id: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, title: `Titel ${id}`, cwd: '/p', repos: ['/w', '/p'], startedAt: 0, updatedAt: 0, toolCount: 0, messageCount: 3, mix: [0, 0, 0, 0, 0], topTools: [], usage: {}, lastText: '', lastStep: '', state: 'ready', external: false, ...more });
const terminal = (id: string, more: Partial<OpenTerminal> = {}): OpenTerminal => ({ id, kind: 'claude', cwd: '/p', project: '/p', title: '', sessionId: `s-${id}`, running: true, ...more });
const panels = { steps: false, diff: false, preview: true };
const data = (more: Partial<Snapshot> = {}) => ({ sessions: [session('s-a'), session('s-b')], terminals: [terminal('a'), terminal('b')], services: [], settings: { workspace: '/w', panels }, projects: [{ path: '/p' }], notes: [], github: { issues: [], pulls: [] }, ...more }) as unknown as Snapshot;
const screen = { view: { kind: 'terminal', id: 'a' } as const, beside: null, shells: [], preview: { url: 'http://localhost:3000/kasse', shownAt: 0, simulators: [] }, widths: { 'columns:terminal-preview': '{"terminal":3}' } };

test('Workplace: session, beside it, parts, widths, page and server', () => {
    const shell = terminal('dev', { kind: 'shell', title: 'laden: pnpm dev', sessionId: undefined as never });
    const found = placeOnScreen({ ...screen, beside: { kind: 'project', id: '/p' }, shells: ['a'], preview: { ...screen.preview, side: 'preview' }, data: data({ terminals: [terminal('a'), shell], services: [{ isDev: true, repo: '/p' }] as Snapshot['services'] }) });
    assert.deepEqual(found, { project: '/p', place: { main: { kind: 'terminal', id: 'a', sessionId: 's-a' }, beside: { kind: 'project', id: '/p' }, isShell: true, panels, widths: screen.widths, side: 'preview', url: 'http://localhost:3000/kasse', simulators: [], hadServer: true, scripts: ['pnpm dev'] } });
});

test('Workplace: only sessions with a conversation, no foreign pages and no shown images', () => {
    assert.equal(placeOnScreen({ ...screen, view: null, data: data() }), undefined);
    assert.equal(placeOnScreen({ ...screen, view: { kind: 'project', id: '/p' }, data: data() }), undefined);
    assert.equal(placeOnScreen({ ...screen, data: data({ sessions: [session('s-a', { messageCount: 0 })] }) }), undefined);
    for (const [url, kept] of [['https://example.com/', ''], ['bilder://1', ''], ['simulator://ABC-1', 'simulator://ABC-1']]) assert.equal(placeOnScreen({ ...screen, preview: { ...screen.preview, url: url ?? '' }, data: data() })?.place.url, kept);
    const { project: _none, ...free } = terminal('a');
    assert.equal(placeOnScreen({ ...screen, data: data({ terminals: [free] }) })?.project, '/p');
});

test('Finding again: open, to be resumed, new window for the same session, gone', () => {
    const saved = { kind: 'terminal', id: 'a', sessionId: 's-a' } as const;
    assert.deepEqual(findView(saved, data()), { view: { kind: 'terminal', id: 'a' } });
    assert.deepEqual(findView(saved, data({ terminals: [terminal('neu', { sessionId: 's-a' })] })), { view: { kind: 'terminal', id: 'neu' } });
    assert.deepEqual(findView(saved, data({ terminals: [] })), { resume: 's-a' });
    assert.deepEqual(findView(saved, data({ terminals: [], sessions: [session('s-a', { external: true })] })), { view: { kind: 'session', id: 's-a' } });
    assert.equal(findView(saved, data({ terminals: [], sessions: [] })), undefined);
    assert.equal(findView({ kind: 'note', id: 'x' }, data()), undefined);
    assert.deepEqual(findView({ kind: 'project', id: '/p' }, data()), { view: { kind: 'project', id: '/p' } });
});

test('Carrying on only exists as long as the session does, broken entries are skipped', () => {
    const { place } = placeOnScreen({ ...screen, data: data() }) ?? {};
    const places = readPlaces(JSON.stringify({ '/p': place, '/q': { main: 1 } }));
    assert.deepEqual(Object.keys(places), ['/p']);
    assert.equal(resumeTitle(places['/p'], [session('s-a')]), 'Titel s-a');
    assert.deepEqual([...resumable(places as Record<string, Workplace>, [session('s-a')], [{ path: '/p' }, { path: '/q' }] as Project[])], ['/p']);
    assert.equal(resumable(places, [], [{ path: '/p' }] as Project[]).size, 0);
    assert.deepEqual(readPlaces('kaputt'), {});
});
