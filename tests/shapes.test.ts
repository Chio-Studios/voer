Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => undefined } });
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GitHubPull } from '../src/shared/github.ts';
const { isReadyToMerge, pullReason } = await import('../src/renderer/lib/waiting.ts');
const { getOptions } = await import('../src/renderer/map/options.ts');

const pull = (more: Partial<GitHubPull>) => ({ isMine: true, wantsReview: false, checks: 'passed', review: 'approved', openThreads: 0, ...more }) as GitHubPull;

test('Tickets: green only if nothing is left but merging, and never without a reason', () => {
    assert.equal(isReadyToMerge(pull({})), true);
    assert.notEqual(pullReason(pull({})), '');
    for (const more of [{ checks: 'failed' }, { checks: 'running' }, { review: 'changes' }, { review: '' }, { openThreads: 2 }, { wantsReview: true }, { isMine: false }] as Partial<GitHubPull>[]) assert.equal(isReadyToMerge(pull(more)), false, JSON.stringify(more));
    assert.equal(pullReason(pull({ checks: 'running' })), '');
});

test('Shapes: folders and notes are what everyone starts with', () => {
    assert.equal(getOptions().shapes, 'folders');
});
