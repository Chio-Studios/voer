import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { backgroundShells, commandLabel, readOutput } from '../src/main/claude/background.ts';
import { claudeProblems, runningVersion } from '../src/main/claude/claude-check.ts';
import { ClaudeStatusFiles, parseStatusInput } from '../src/main/claude/claude-status.ts';
import { Master, type MasterAccess } from '../src/main/claude/master.ts';
import { McpServer } from '../src/main/claude/mcp-server.ts';
import { Team } from '../src/main/claude/team.ts';
import { isStoppedBy, workerState } from '../src/main/claude/session-state.ts';
import { sessionState } from '../src/main/claude/session-state.ts';
import { PREVIEW_TOOLS } from '../src/main/preview/preview-tools.ts';
import { parseProcesses } from '../src/main/platform/mac/processes.ts';
import { shellCommand } from '../src/main/system/processes.ts';
import { subagentsOf } from '../src/main/transcripts/subagents.ts';
import { feedFile } from '../src/main/transcripts/transcript-file.ts';
import { TranscriptParser } from '../src/main/transcripts/transcript-parser.ts';
import { TESTED, versionFit } from '../src/shared/claude-version.ts';
import { SessionBoard } from '../src/main/hub/SessionBoard.ts';
import { SnapshotStore } from '../src/main/hub/SnapshotStore.ts';
import type { Terminals } from '../src/main/claude/terminals.ts';
import type { Transcripts } from '../src/main/transcripts/transcripts.ts';
import type { OpenTerminal, SessionSummary, Snapshot } from '../src/shared/types.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));

const line = (type: string, content: unknown, more = {}) => `${JSON.stringify({ type, timestamp: '2026-12-23T10:00:00.000Z', cwd: '/x/projekt', message: { content }, ...more })}\n`;
const use = (id: string, name: string, input: object) => line('assistant', [{ type: 'tool_use', id, name, input }]);

test('State of a session', () => {
    const base = { asking: false, unseen: false, hasTerminal: false };
    assert.equal(sessionState(base), 'ended');
    assert.equal(sessionState({ ...base, hasTerminal: true }), 'paused');
    assert.equal(sessionState({ ...base, live: 'busy' }), 'busy');
    assert.equal(sessionState({ ...base, live: 'busy', asking: true }), 'asks');
    assert.equal(sessionState({ ...base, live: 'idle', unseen: true }), 'done');
    assert.equal(sessionState({ ...base, live: 'idle' }), 'ready');
});

test('Background shells: command taken out of its wrapper, running commands don’t count, ports belong to them', () => {
    const wrap = (command: string) => `/bin/zsh -c source /x/shell-snapshots/a.sh 2>/dev/null || true && { \\builtin test; } && eval '${command}' < /dev/null && pwd -P >| /tmp/x`;
    assert.equal(shellCommand(wrap(`awk '"'"'{print}'"'"'`)), "awk '{print}'");
    assert.equal(shellCommand('node server.js'), undefined);
    const processes = parseProcesses(['  10     1    01:00:00 claude', `  11    10 1-02:00:05 ${wrap('cd /a && pnpm dev')}`, '  12    11       00:10 node vite', `  13    10       00:02 ${wrap('sleep 5')}`].join('\n'));
    assert.equal(processes.get(11)?.seconds, 93_605);
    const parser = new TranscriptParser('alt', false);
    const range = { offset: 0, length: 0 };
    parser.feed(use('b1', 'Bash', { command: 'cd /a && pnpm dev', description: 'Startet den Dev-Server' }), range);
    parser.feed(line('user', [{ type: 'tool_result', tool_use_id: 'b1', content: 'Command running in background with ID: b1. Output is being written to: /private/tmp/claude-501/-x/s/tasks/b1.output. You will' }]), range);
    const current = new TranscriptParser('neu', false);
    current.feed(JSON.stringify({ type: 'derived-from', sessions: [{ id: 'alt', via: 'clear' }] }), range);
    current.feed(use('b2', 'Bash', { command: 'sleep 5' }), range);
    assert.equal(current.summary().previous, 'alt');
    const service = { port: 5173, pid: 12, command: 'node', cwd: '/a', repo: '/a', title: '', isPage: true, isDev: true };
    const shells = backgroundShells(processes, [{ pid: 10, sessionId: 'neu', status: 'busy', name: '', cwd: '/', version: '' }], [parser.summary(), current.summary()], [service]);
    assert.deepEqual(shells.map(({ pid, label, ports, output }) => [pid, label, ports, output]), [[11, 'Startet den Dev-Server', [5173], '/private/tmp/claude-501/-x/s/tasks/b1.output']]);
    assert.equal(commandLabel('cd /a; pnpm dev --port 3'), 'pnpm dev --port 3');
    assert.throws(() => readOutput('/etc/hosts'));
});

test('MCP: only with its own key, not from the browser, shows pages at the right window', async () => {
    const calls: unknown[] = [];
    const server = new McpServer(join(folder, 'daten'), { ownerName: () => 'Kim', isMaster: (id) => id === 't2',
        useShares: async (_id, tool) => tool, listSessions: () => 'alle',
        readSession: async () => 'gelesen',
        sendToSession: () => 'geschickt',
        startSession: () => 'gestartet',
        projectOf: (id) => (id === 't1' ? '/w/projects/shop' : undefined),
        createWorktree: async (id, { name }) => `${id} ${name}`,
        worktreeEvent: async (id, event, { name }) => { if (name === 'nein') throw new Error('geht nicht'); calls.push([id, event]); return '/w/worktrees/shop/x'; },
        tellMaster: (id, { text }) => (calls.push([id, text]), 'notiert'),
        showSimulator: () => '',
        showPreview: (id, page) => (calls.push([id, page.url]), 'gezeigt'), hidePreview: () => '', showImages: async (id, { images }) => (calls.push([id, images]), 'gezeigt'), requestApproval: () => 'eingetragen', listOpen: () => 'nichts',
        usePreview: async (id, tool) => (calls.push([id, tool]), [{ type: 'image', data: 'AA==', mimeType: 'image/png' }]) });
    await server.start();
    try {
        const config = JSON.parse(readFileSync(server.configFor('t1'), 'utf8')) as { mcpServers: { voer: { url: string; headers: Record<string, string> } } };
        const { url, headers } = config.mcpServers.voer;
        const send = (body: object, more: Record<string, string> = {}) => fetch(url, { method: 'POST', headers: { ...headers, ...more }, body: JSON.stringify({ jsonrpc: '2.0', ...body }) });
        assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 401);
        assert.equal((await send({ id: 1, method: 'ping' }, { origin: 'http://boese.example' })).status, 403);
        assert.equal((await send({ method: 'notifications/initialized' })).status, 202);
        const tools = (await (await send({ id: 2, method: 'tools/list' })).json()) as { result: { tools: { name: string }[] } };
        assert.deepEqual(tools.result.tools.map((tool) => tool.name), ['show_preview', 'show_images', 'show_simulator', 'hide_preview', 'request_approval', 'list_open', 'create_worktree', 'tell_master', 'list_shared', 'search_shared', 'read_shared', 'fetch_shared', 'send_shared', 'compare_rules', ...PREVIEW_TOOLS.map((tool) => tool.name)]);
        await send({ id: 3, method: 'tools/call', params: { name: 'show_preview', arguments: { url: 'http://localhost:1/x', title: 'X' } } });
        const image = (await (await send({ id: 4, method: 'tools/call', params: { name: 'capture_preview', arguments: {} } })).json()) as { result: { content: { type: string }[] } };
        assert.equal(image.result.content[0]?.type, 'image');
        await send({ id: 6, method: 'tools/call', params: { name: 'show_images', arguments: { title: 'Wahl', images: [{ path: '/x.png', title: 'A' }] } } });
        assert.deepEqual(calls, [['t1', 'http://localhost:1/x'], ['t1', 'capture_preview'], ['t1', [{ path: '/x.png', title: 'A' }]]]);
        const master = JSON.parse(readFileSync(server.configFor('t2'), 'utf8')) as typeof config;
        const refused = (await (await fetch(url, { method: 'POST', headers: master.mcpServers.voer.headers, body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'click_preview', arguments: {} } }) })).json()) as { result: { isError?: boolean } };
        assert.equal(refused.result.isError, true);
        server.forget('t1');
        assert.equal((await send({ id: 7, method: 'ping' })).status, 401);
    } finally {
        server.stop();
    }
});

test('Status line: the script stores the values and still calls the person’s own', () => {
    const files = new ClaudeStatusFiles(join(folder, "mit ' Zeichen"));
    const { statusLine, disableAgentView } = JSON.parse(files.settings('cat >/dev/null; echo eigene')) as { statusLine: { command: string }; disableAgentView: boolean };
    assert.equal(disableAgentView, true);
    const input = JSON.stringify({ session_id: 'abc-1', model: { display_name: 'Opus' }, context_window: { used_percentage: 43, total_input_tokens: 425000, context_window_size: 1000000 }, rate_limits: { five_hour: { used_percentage: 2, resets_at: 1798000000 } }, prompt_cache: { warm: true, ttl: '1h', expires_at: 1798000100 }, cost: { total_cost_usd: 1.5 } });
    assert.equal(execFileSync('/bin/sh', ['-c', statusLine.command], { input }).toString().trim(), 'eigene');
    const [status] = files.read();
    assert.deepEqual([status?.sessionId, status?.contextUsed, status?.fiveHours?.resetsAt, status?.week], ['abc-1', 43, 1798000000000, undefined]);
    assert.deepEqual(status?.cache, { isWarm: true, expiresAt: 1798000100000 });
});

test('Master: leads other sessions but never answers open questions', async () => {
    const session = (id: string, state: SessionSummary['state'], more = {}): SessionSummary => ({ id, title: `Titel ${id}`, cwd: '/', repos: [], startedAt: 0, updatedAt: 0, toolCount: 0, messageCount: 0, mix: [0, 0, 0, 0, 0], topTools: [], usage: {}, lastText: '', lastStep: '', state, external: false, ...more });
    const terminal = (id: string, sessionId: string, more = {}): OpenTerminal => ({ id, kind: 'claude', cwd: '/', title: '', sessionId, running: true, ...more });
    const sent: string[] = [];
    const access: MasterAccess = {
        sessions: () => [session('a', 'ready', { terminalId: 'ta' }), session('b', 'asks', { terminalId: 'tb' }), session('c', 'busy', { external: true }), session('w', 'busy', { lead: 'a' }), session('m', 'ready', { terminalId: 'tm' }), session('p', 'paused', { terminalId: 'tp' }), session('q', 'paused', { terminalId: 'tq', hasOpenQuestion: true }), session('e', 'ended')],
        terminals: () => [terminal('ta', 'a'), terminal('tb', 'b'), terminal('tm', 'm', { role: 'master' }), terminal('tp', 'p', { running: false }), terminal('tq', 'q', { running: false })],
        messages: async () => [{ at: 0, from: 'claude', text: 'Stand' }],
        deliver: (id, text, isSent) => void sent.push(`${id}${isSent ? '' : ' nur eingesetzt'}: ${text}`),
        startClaude: () => terminal('neu', 'n'),
        wake: (id) => void sent.push(`${id} geweckt`),
        projectRoots: () => [folder],
        ownerName: () => 'Kim',
        title: () => 'Vör Master',
        takeHints: () => hints.splice(0).join(''),
    };
    const hints = ['Hinweis aus dem Shop'];
    const master = new Master(access);
    master.send('a', 'Mach weiter', true);
    master.send('Titel a', 'Entwurf', false);
    assert.deepEqual(sent, ['ta: Vom Vör Master: Mach weiter', 'ta nur eingesetzt: Vom Vör Master: Entwurf']);
    for (const target of ['b', 'c', 'w', 'm', 'q', 'e', 'gibt es nicht']) assert.throws(() => master.send(target, 'x', true), target);
    assert.equal(sent.length, 2);
    assert.match(master.send('p', 'Weiter', true), /was paused/);
    assert.deepEqual(sent.slice(2), ['tp: Vom Vör Master: Weiter', 'tp geweckt']);
    assert.match(master.list(), /Titel a[\s\S]*worker Titel w[\s\S]*Hinweis aus dem Shop/);
    assert.doesNotMatch(master.list(), /Hinweis aus dem Shop/);
    assert.doesNotMatch(master.list(), /Titel m|Titel e/);
    assert.match(await master.read('w'), /Stand/);
    assert.throws(() => master.start('/etc', 'x', true));
    assert.throws(() => master.start(join(folder, 'gibt-es-nicht'), 'x', true));
});

test('Workers: only named and background helpers, state from the last line', () => {
    const agents = join(folder, 'proj/lead1/subagents');
    mkdirSync(agents, { recursive: true });
    const put = (id: string, meta: object) => {
        writeFileSync(join(agents, `${id}.jsonl`), line('assistant', [{ type: 'text', text: 'fertig' }], { isSidechain: true }));
        writeFileSync(join(agents, `${id}.meta.json`), JSON.stringify(meta));
    };
    put('agent-1', { name: 'shop-worker', requestShape: 'background' });
    put('agent-2', { description: 'Nachschlagen', requestShape: 'foreground', finished: true });
    const found = subagentsOf(join(folder, 'proj'), 'lead1');
    assert.deepEqual(found.map(({ name, lead, finished }) => [name, lead, finished]), [['shop-worker', 'lead1', false]]);
    const parser = new TranscriptParser('agent-1', false, true);
    feedFile(parser, join(agents, 'agent-1.jsonl'), 0, false);
    assert.equal(parser.summary().isAnswered, true);
    assert.equal(workerState({ isAnswered: true }, true), 'ready');
    assert.equal(workerState({ isAnswered: false }, true), 'busy');
    assert.equal(workerState({ isAnswered: false }, false), 'ended');
});

test('Workers: task from the wrapper of the lead, report from the message to it', () => {
    const parser = new TranscriptParser('agent-2', false, true);
    const feed = (type: 'user' | 'assistant', content: unknown) => parser.feed(line(type, content, { isSidechain: true }).trim(), { offset: 0, length: 0 });
    const wrapped = (text: string) => `<teammate-message teammate_id="team-lead" summary="x">\n${text}\n</teammate-message>`;
    feed('user', wrapped('Bau den Warenkorb'));
    assert.deepEqual(parser.report(), { brief: 'Bau den Warenkorb', report: '' });
    feed('assistant', [{ type: 'tool_use', id: 's1', name: 'SendMessage', input: { to: 'team-lead', message: 'Fertig, 12 Tests grün' } }]);
    feed('assistant', [{ type: 'text', text: 'fertig' }]);
    assert.deepEqual(parser.report(), { brief: 'Bau den Warenkorb', report: 'Fertig, 12 Tests grün' });
    assert.deepEqual([parser.summary().lastText, parser.summary().isAnswered], ['Fertig, 12 Tests grün', true]);
    feed('user', wrapped('{"type":"shutdown_request"}'));
    assert.equal(parser.summary().isAnswered, true);
    feed('user', wrapped('Jetzt die Kasse'));
    assert.equal(parser.summary().isAnswered, false);
    feed('assistant', [{ type: 'text', text: 'Kasse steht' }]);
    assert.deepEqual(parser.report(), { brief: 'Bau den Warenkorb', report: 'Kasse steht' });
});

test('Steering workers: goes to the lead, never into an open question', () => {
    const entry = (id: string, state: SessionSummary['state'], lead?: string) => ({ id, title: `Titel ${id}`, state, ...(lead ? { lead } : {}) }) as unknown as SessionSummary;
    const sent: string[] = [];
    const team = new Team({
        sessions: () => [entry('a', 'busy'), entry('b', 'asks'), entry('c', 'ready'), entry('agent-x1', 'busy', 'a'), entry('agent-x2', 'busy', 'b'), entry('agent-x3', 'busy', 'c'), entry('agent-x4', 'ended', 'a')],
        terminals: () => ['a', 'b'].map((id) => ({ id: `t${id}`, kind: 'claude', cwd: '/', title: '', sessionId: id, running: true })),
        deliver: (id, text, isSent) => void sent.push(`${id} ${isSent} ${text}`),
    });
    team.tell('agent-x1', 'Nimm Cent');
    team.stop('agent-x1');
    assert.match(sent[0] ?? '', /^ta true .*Titel agent-x1.*Kennung x1[\s\S]*Nimm Cent$/);
    assert.match(sent[1] ?? '', /^ta true Halte .*x1/);
    team.tell('agent-x4', 'Noch etwas');
    for (const [id, reason] of [['agent-x2', /wartet auf eine Antwort/], ['agent-x3', /läuft nicht/], ['agent-x4', /schon fertig/], ['a', /gibt es nicht/]] as const) assert.throws(() => team.stop(id), reason);
    assert.throws(() => team.tell('agent-x1', '  '), /fehlt/);
    assert.equal(sent.length, 3);
});

test('Workers: stopped is only noted at the lead, and only until it writes again', () => {
    const parser = new TranscriptParser('lead', false);
    const feed = (type: 'user' | 'assistant', content: unknown) => parser.feed(line(type, content).trim(), { offset: 0, length: 0 });
    feed('assistant', [{ type: 'tool_use', id: 's1', name: 'TaskStop', input: { task_id: 'azaehler-1' } }, { type: 'tool_use', id: 's2', name: 'TaskStop', input: { task_id: 'schnell' } }]);
    assert.equal(parser.summary().stopped, undefined);
    feed('user', [{ type: 'tool_result', tool_use_id: 's1', content: 'ok' }, { type: 'tool_result', tool_use_id: 's2', content: 'gibt es nicht', is_error: true }]);
    const { stopped } = parser.summary();
    const at = Date.parse('2026-12-23T10:00:00.000Z');
    assert.deepEqual(stopped, { 'azaehler-1': at });
    const worker = (updatedAt: number) => ({ id: 'agent-azaehler-1', title: 'zaehler', updatedAt });
    assert.deepEqual([isStoppedBy(stopped, worker(at - 5000)), isStoppedBy(stopped, worker(at + 60_000)), isStoppedBy(undefined, worker(at))], [true, false, false]);
    assert.equal(isStoppedBy({ zaehler: at }, worker(at)), true);
});

test('Claude Code: unknown and too old versions are reported, later patches are not', () => {
    const later = TESTED.newest.replace(/\d+$/, (patch) => String(Number(patch) + 1));
    assert.deepEqual([TESTED.oldest, TESTED.newest, later, '2.1.200', '2.2.0', '3.0.0', 'nightly'].map(versionFit), ['ok', 'ok', 'newer', 'old', 'unknown', 'unknown', 'unknown']);
    assert.deepEqual([later, '3.0.0', '2.1.9', ''].map((version) => claudeProblems(version, []).map(({ id }) => id)), [[], ['claude-unknown'], ['claude-old'], []]);
    assert.deepEqual(claudeProblems(TESTED.newest, ['sessions/*.json: sessionId']).map(({ id }) => id), ['claude-format']);
    const live = (version: string) => ({ pid: 1, sessionId: version, status: '', name: '', cwd: '', version });
    assert.equal(runningVersion([live('2.1.99'), live('2.1.320'), live('')]), '2.1.320');
});

test('Status line: without any context there are no false zeros', () => {
    assert.equal(parseStatusInput({ session_id: 'a', model: {} }, 0), undefined);
    assert.equal(parseStatusInput({ session_id: 'a', context_window: { used_percentage: 12 } }, 0)?.contextUsed, 12);
});

test('Sessions: a finished master is no longer waiting once it is in view, and does not make other sessions count as hidden', () => {
    const store = new SnapshotStore({ terminals: [{ id: 'm', kind: 'claude', cwd: '/', role: 'master', sessionId: 's-m' }, { id: 't', kind: 'claude', cwd: '/', sessionId: 's-t' }], pages: [] } as unknown as Snapshot, () => undefined);
    const terminals = { list: () => store.current.terminals, followSessions: () => undefined, ofSession: (id: string) => store.current.terminals.find((entry) => entry.sessionId === id), isHeldAtStart: () => false } as unknown as Terminals;
    const board = new SessionBoard(store, { transcripts: () => ({ sessions: [], complete: true }) as unknown as Transcripts, terminals: () => terminals, isFocused: () => true, prunePreviews: () => undefined, onAttention: () => undefined });
    const run = (status: string) => board.follow([{ sessionId: 's-m', status, cwd: '/', pid: 1, name: '', version: '' }] as never);
    const state = () => store.current.sessions.find((entry) => entry.id === 's-m')?.state;
    run('busy');
    run('idle');
    assert.equal(state(), 'done');
    board.view(['s-m']);
    assert.equal(state(), 'ready');
    assert.equal(board.isElsewhere('t'), false);
    board.view(['s-t', 's-m']);
    assert.deepEqual([board.isElsewhere('t'), board.isElsewhere('m')], [false, false]);
});
