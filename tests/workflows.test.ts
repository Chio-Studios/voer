import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const folder = resolve(import.meta.dirname, '../.github/workflows');
const workflows = readdirSync(folder).map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8').replace(/^\s*#.*$/gm, '') }));

test('Workflows: foreign actions pinned to a commit, nothing runs with rights for foreign pull requests', () => {
    assert.ok(workflows.length >= 2);
    for (const { name, text } of workflows) {
        const jobs = text.slice(text.indexOf('\njobs:')).match(/^ {2}\w+:$/gm)?.length;
        assert.equal(text.match(/^ {4}if: github\.repository == 'Chio-Studios\/voer'$/gm)?.length, jobs, name);
        for (const [, action] of text.matchAll(/uses:\s*(\S+)/g)) assert.match(action ?? '', /^[\w./-]+@[0-9a-f]{40}$/, name);
        assert.doesNotMatch(text, /pull_request_target|workflow_run/, name);
        assert.match(text, /^permissions:\n {2}contents: read$/m, name);
        if (/pull_request/.test(text)) assert.doesNotMatch(text, /secrets\.|: write/, name);
    }
});

test('Workflows: secrets only in the part with the environment “release”, nothing is installed there', () => {
    const release = workflows.find(({ name }) => name === 'release.yml')?.text ?? '';
    const jobs = release.slice(release.indexOf('\njobs:')).split(/\n(?= {2}\w+:\n)/).slice(1);
    assert.deepEqual(jobs.map((job) => /^ {2}(\w+):/.exec(job)?.[1]), ['build', 'sign', 'windows', 'seal', 'draft']);
    for (const job of jobs) {
        const hasSecrets = /secrets\./.test(job);
        assert.equal(hasSecrets, /environment: release/.test(job));
        if (hasSecrets) assert.doesNotMatch(job, /pnpm|npm |npx|corepack|: write/);
    }
    assert.match(release, /tags: \['v\*'\]/);
    const job = (name: string) => jobs.find((entry) => entry.startsWith(`  ${name}:`)) ?? '';
    // Each part only sees its own keys, and nothing is published before both have worked.
    assert.doesNotMatch(job('seal'), /MAC_|APPLE_/);
    assert.doesNotMatch(job('sign'), /UPDATE_SIGNING_KEY/);
    assert.match(job('draft'), /needs: \[sign, seal\]/);
    assert.match(job('draft'), /--draft/);
    // No code of other packages runs next to a signed file, and none of its files can take the place of one.
    assert.match(job('sign'), /needs: \[build, windows\]/);
    assert.match(job('seal'), /needs: \[build, windows\]/);
    assert.doesNotMatch(job('draft'), /\*\./);
});
