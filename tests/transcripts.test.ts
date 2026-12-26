import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { TextIndex } from '../src/main/transcripts/search.ts';
import { feedFile, readRange } from '../src/main/transcripts/transcript-file.ts';
import { readShot, readStepDetail, toolLabel, TranscriptParser, visibleText } from '../src/main/transcripts/transcript-parser.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));

const line = (type: string, content: unknown, more = {}) => `${JSON.stringify({ type, timestamp: '2026-12-23T10:00:00.000Z', cwd: '/x/projekt', message: { content }, ...more })}\n`;
const use = (id: string, name: string, input: object) => line('assistant', [{ type: 'tool_use', id, name, input }]);
const PIXEL = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } };

test('Reads steps, images, services and messages, and later only what is new', () => {
    const path = join(folder, 'abc.jsonl');
    writeFileSync(path, line('user', 'Bau mir was mit Ümläuten') + use('t1', 'mcp__chrome__navigate', { url: 'http://localhost:3300/docs' }) + '{"halbe Zeile');
    const parser = new TranscriptParser('abc', true);
    const offset = feedFile(parser, path, 0, false);
    assert.equal(parser.detail().steps[0]?.state, 'running');
    assert.deepEqual(parser.detail().ports, [3300]);
    writeFileSync(path, line('user', 'Bau mir was mit Ümläuten') + use('t1', 'mcp__chrome__navigate', { url: 'http://localhost:3300/docs' }));
    appendFileSync(path, line('user', [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'ok' }, PIXEL] }]) + `${JSON.stringify({ type: 'ai-title', aiTitle: 'Mein Titel' })}\n`);
    feedFile(parser, path, offset, false);
    const detail = parser.detail();
    assert.equal(detail.steps.length, 1);
    assert.equal(detail.steps[0]?.state, 'ok');
    assert.equal(detail.shots.length, 1);
    assert.equal(detail.messages[0]?.text, 'Bau mir was mit Ümläuten');
    assert.deepEqual(parser.summary().mix, [0, 0, 0, 1, 0]);
    assert.equal(parser.summary().messageCount, 1);
    assert.equal(parser.summary().title, 'Mein Titel');
    const place = parser.ranges.get('t1');
    assert.ok(place?.result);
    assert.equal(readShot('t1', 0, readRange(path, place.result)), 'data:image/png;base64,AAAA');
    assert.equal(readStepDetail('t1', readRange(path, place.use), readRange(path, place.result)).output, 'ok');
});

test('An image from the person and edited files are in the transcript', () => {
    const parser = new TranscriptParser('x', true);
    const range = { offset: 0, length: 0 };
    const sent = line('user', [{ type: 'text', text: 'Schau mal' }, PIXEL], { uuid: 'n1' });
    parser.feed(sent, range);
    parser.feed(use('e', 'Edit', { file_path: '/x/a.ts' }) , range);
    parser.feed(use('r', 'Read', { file_path: '/x/b.ts' }), range);
    parser.feed(use('b', 'Bash', { command: 'rm alt.ts' }), range);
    assert.deepEqual(parser.detail().shots.map(({ stepId, from }) => [stepId, from]), [['n1', 'user']]);
    assert.equal(readShot('n1', 0, sent), 'data:image/png;base64,AAAA');
    assert.deepEqual(parser.work().edited, ['/x/a.ts']);
    assert.deepEqual(parser.work().removals, ['rm alt.ts']);
    assert.equal(parser.work().commandTimes.length, 1);
});

test('Tools count once, whichever kind of line they come in first', () => {
    const parser = new TranscriptParser('x', true);
    const range = { offset: 0, length: 0 };
    const raw = (entry: object) => JSON.stringify({ timestamp: '2026-12-23T10:00:05.000Z', ...entry });
    const started = raw({ type: 'call-started', toolUseId: 'c1', name: 'Bash', input: { command: 'ls' } });
    const result = [{ type: 'tool_result', tool_use_id: 'c1', content: [{ type: 'text', text: 'ok' }, PIXEL] }];
    parser.feed(started, range);
    assert.equal(parser.detail().steps[0]?.state, 'running');
    parser.feed(JSON.stringify({ type: 'api-request-blob', message: { role: 'user', content: result } }), range);
    parser.feed(raw({ type: 'api-request', timestamp: '2026-12-23T10:00:09.000Z' }), range);
    assert.equal(parser.detail().steps[0]?.durationMs, 4000);
    parser.feed(use('c1', 'Bash', { command: 'ls' }), range);
    parser.feed(line('user', result), range);
    assert.equal(parser.detail().steps.length, 1);
    assert.equal(parser.detail().shots.length, 1);
    assert.equal(parser.summary().toolCount, 1);
    assert.equal(readStepDetail('c1', started, undefined).input, 'ls');
});

test('An open question counts until it is answered', () => {
    const parser = new TranscriptParser('x', false);
    const range = { offset: 0, length: 0 };
    parser.feed(use('q', 'AskUserQuestion', { questions: [{ question: 'Welche Farbe?' }] }), range);
    assert.equal(parser.summary().asking, true);
    assert.equal(parser.summary().lastStep, 'Welche Farbe?');
    parser.feed(line('user', [{ type: 'tool_result', tool_use_id: 'q', content: 'Rot' }]), range);
    assert.equal(parser.summary().asking, false);
});

test('Hints for Claude are not in the transcript', () => {
    assert.equal(visibleText('Hallo<system-reminder>geheim</system-reminder> du'), 'Hallo du');
    assert.equal(toolLabel({ file_path: '/a/b/c.ts' }), 'b/c.ts');
});

test('Search: all words in one message, deleted sessions disappear', () => {
    const index = new TextIndex(join(folder, 'search'));
    index.write('a', ['Wir bauen den Login um', 'Etwas anderes'], true);
    index.write('a', ['Der LOGIN ist jetzt fertig umgebaut'], false);
    index.write('b', ['Login hier', 'umgebaut dort'], true);
    assert.deepEqual(index.find('login umgebaut', ['a', 'b']).map((hit) => hit.sessionId), ['a']);
    assert.equal(index.find('login', ['b', 'a']).length, 3);
    index.keep(new Set(['b']));
    assert.equal(index.find('fertig', ['a', 'b']).length, 0);
});

test('Usage: an answer in several lines counts once', () => {
    const parser = new TranscriptParser('x', false);
    const range = { offset: 0, length: 0 };
    const answer = (id: string, output: number) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-23T10:00:00.000Z', message: { id, model: 'claude-opus-5-6', usage: { input_tokens: 100, output_tokens: output }, content: [] } });
    parser.feed(answer('m1', 10), range);
    parser.feed(answer('m1', 20), range);
    parser.feed(answer('m2', 0), range);
    assert.deepEqual(parser.summary().usage, { '2026-12-23': 300 });
});
