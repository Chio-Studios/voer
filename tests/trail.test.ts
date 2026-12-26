import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createKnown } from '../src/main/app/known.ts';
import { docTarget } from '../src/renderer/lib/doc-link.ts';
import { nextTrail } from '../src/renderer/lib/trail.ts';
import type { Snapshot, View } from '../src/shared/types.ts';

const project: View = { kind: 'project', id: '/shop' };
const issue: View = { kind: 'task', id: 'https://github.com/a/b/issues/1' };
const doc: View = { kind: 'doc', id: '/shop/README.md' };
const session: View = { kind: 'terminal', id: 't1' };

test('Way back: remembers steps, does not run in circles and ends in sessions', () => {
    assert.deepEqual(nextTrail([], null, project), []);
    assert.deepEqual(nextTrail([], project, issue), [project]);
    assert.deepEqual(nextTrail([project], issue, doc), [project, issue]);
    assert.deepEqual(nextTrail([project, issue], doc, project), []);
    assert.deepEqual(nextTrail([project], issue, issue), [project]);
    assert.deepEqual(nextTrail([project], issue, session), []);
    assert.deepEqual(nextTrail([], session, issue), [session]);
});

test('Links in documents count from their folder', () => {
    assert.equal(docTarget('/shop/docs/info.md', 'tasks.md#offen'), '/shop/docs/tasks.md');
    assert.equal(docTarget('/shop/docs/info.md', '../README.md'), '/shop/README.md');
    assert.equal(docTarget('/shop/README.md', './docs/mit%20Leer.md'), '/shop/docs/mit Leer.md');
});

test('Documents: only Markdown from a project, not even through a link that leads out', () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'doc-')));
    try {
        const shop = join(folder, 'shop');
        mkdirSync(shop);
        for (const file of ['geheim.md', 'shop/README.md', 'shop/.env']) writeFileSync(join(folder, file), 'x');
        symlinkSync(join(folder, 'geheim.md'), join(shop, 'link.md'));
        const known = createKnown(() => ({ projects: [{ path: shop }] }) as unknown as Snapshot);
        assert.equal(known.doc(join(shop, 'README.md')), join(shop, 'README.md'));
        for (const path of ['shop/.env', 'geheim.md', 'shop/../geheim.md', 'shop/link.md', 'shop/fehlt.md']) assert.throws(() => known.doc(`${folder}/${path}`));
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});
