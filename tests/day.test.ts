import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readSettings } from '../src/main/app/store.ts';
import { planIn, readDayFile, readPlan } from '../src/main/day/day-files.ts';
import { readDayReview } from '../src/main/day/day-review.ts';
import { readClosedIssues } from '../src/main/github/issues.ts';
import { parseBlocks } from '../src/renderer/lib/markdown-blocks.ts';

const folder = mkdtempSync(join(tmpdir(), 'workspace-day-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const noon = (day: number) => new Date(2026, 11, day, 12).getTime();
const put = (name: string, text: string) => writeFileSync(join(folder, name), text);

test('Plan: the section “Tomorrow” up to the next heading, in every notation', () => {
    assert.equal(planIn('# Tag\n\n## Gemacht\n- a\n\n## Morgen\n0. Wichtig\n   - Frist\n1. Dann\n\n## Notizen\n- z'), '0. Wichtig\n   - Frist\n1. Dann');
    assert.equal(planIn('## Morgen (Reihenfolge)\n1. a\n### Später\n2. b'), '1. a\n### Später\n2. b');
    assert.equal(planIn('## Was morgen dran ist\n- a\n# Ende'), '- a');
    assert.equal(planIn('## Plan für morgen\n- a'), '- a');
    assert.deepEqual(['## Morgenroutine\n- a', 'Morgen wird gut', '## Heute\n- a'].map(planIn), ['', '', '']);
});

test('Plan: yesterday’s in the morning, the new one in the evening, nothing old and nothing from the future', () => {
    assert.equal(readPlan(join(folder, 'fehlt'), noon(24)), null);
    assert.equal(readPlan('', noon(24)), null);
    put('tag-2026-12-10.md', '## Morgen\n- uralt');
    put('day-2026-12-22.md', '## Morgen\n- vorgestern');
    put('tag-2026-12-23.md', '## Morgen\n- gestern');
    put('tag-2026-12-30.md', '## Morgen\n- Zukunft');
    put('tag-notiz.md', '## Morgen\n- anderes');
    assert.deepEqual(readPlan(folder, noon(24)), { from: '2026-12-23', isForToday: true, text: '- gestern' });
    assert.deepEqual(readPlan(folder, noon(23)), { from: '2026-12-23', isForToday: false, text: '- gestern' });
    assert.equal(readPlan(folder, noon(18))?.from, undefined);
    assert.equal(readPlan(folder, noon(17))?.text, '- uralt');
});

test('Review: exactly today’s file, without it what the app knows remains', async () => {
    put('tag-2026-12-24.md', '# Tag 24.12.\n\n## Gemacht\n- Viel\n');
    mkdirSync(join(folder, 'tag-2026-12-25.md'));
    assert.equal(readDayFile(folder, '2026-12-24'), '# Tag 24.12.\n\n## Gemacht\n- Viel');
    assert.deepEqual(['2026-12-25', '2026-12-26'].map((date) => readDayFile(folder, date)), ['', '']);
    const projects = async () => [{ path: '/p', name: 'p', commits: ['feat: x'], sessions: [] }];
    const asked: number[] = [];
    const closed = async (_own: string[], since: number) => (asked.push(since), []);
    const review = await readDayReview({ folder, own: ['a/b'], projects, closed }, noon(24));
    assert.deepEqual([review.date, review.text.slice(0, 5), review.projects.length, review.errors, asked], ['2026-12-24', '# Tag', 1, [], [new Date(2026, 11, 24).getTime()]]);
    const broken = await readDayReview({ folder, own: ['a/b'], projects: () => Promise.reject(new Error('x')), closed: () => Promise.reject(new Error('x')) }, noon(26));
    assert.deepEqual([broken.text, broken.path, broken.errors.length], ['', join(folder, 'day-2026-12-26.md'), 2]);
});

test('Closed issues: only today’s, one with a new comment does not count', async () => {
    const bin = join(folder, 'bin');
    mkdirSync(bin);
    const issue = (number: number, closedAt: string) => ({ number, title: `T${number}`, url: `u${number}`, closedAt });
    writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nconsole.log(${JSON.stringify(JSON.stringify({ data: { r0: { nameWithOwner: 'a/b', issues: { nodes: [issue(1, '2026-12-24T09:00:00Z'), issue(2, '2026-11-01T09:00:00Z'), issue(3, '2026-12-24T11:00:00Z')] } }, r1: null } }))})`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
        assert.deepEqual((await readClosedIssues(['a/b', 'a/weg'], Date.parse('2026-12-24T00:00:00Z'))).map(({ repo, number }) => [repo, number]), [['a/b', 3], ['a/b', 1]]);
    } finally {
        process.env.PATH = path;
    }
});

test('Time: off at first, once a day, nonsense does not count', async () => {
    assert.deepEqual([readSettings({}).dayReviewAt, readSettings({ dayReviewAt: '18:30' }).dayReviewAt, readSettings({ dayReviewAt: '25:00' }).dayReviewAt], ['', '18:30', '']);
    assert.equal(readSettings({ dayFolder: ' ~/Notizen ' }).dayFolder, '~/Notizen');
    Object.assign(globalThis, { window: { workspace: {} } });
    const { isReviewDue } = await import('../src/renderer/day/evening.ts');
    const at = (hour: number, minute = 0) => new Date(2026, 11, 24, hour, minute).getTime();
    assert.deepEqual([isReviewDue('', null, at(20)), isReviewDue('18:00', null, at(17, 59)), isReviewDue('18:00', null, at(18)), isReviewDue('18:00', '2026-12-24', at(19)), isReviewDue('18:00', '2026-12-23', at(19))], [false, false, true, false, true]);
});

test('Lists: start at their own number, indented lines belong to the item above', () => {
    assert.deepEqual(parseBlocks('0. Wichtig\n   - Frist\n   - Datum\n     überall\n1. Dann\n   mehr dazu'), [{ kind: 'list', ordered: true, start: 0, items: [{ text: 'Wichtig', children: ['Frist', 'Datum überall'] }, { text: 'Dann mehr dazu', children: [] }] }]);
    assert.deepEqual(parseBlocks('  - a\n  - b'), [{ kind: 'list', ordered: false, start: 1, items: [{ text: 'a', children: [] }, { text: 'b', children: [] }] }]);
});
