import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { readAbout } from '../src/main/app/about.ts';

const root = resolve(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

const NOTICE = 'Required Notice: Copyright Chio Studios Inh. Florian Chiorean';

test('License: official text unchanged, required line included', () => {
    assert.equal(createHash('sha256').update(read('LICENSE')).digest('hex'), '56328093d57c87dcf2811ddcc824caf2723a07ffc332e6fbe4f9f108a2893a91');
    for (const path of ['NOTICE', 'README.md']) assert.ok(read(path).split('\n').includes(NOTICE), path);
    const about = readAbout(root, '0.1.0');
    assert.ok(about.license.startsWith(`${NOTICE}\n\n# PolyForm Shield License 1.0.0`));
});

test('License: every shipped package is in LICENSES.md with its copyright', () => {
    const parts = read('LICENSES.md');
    const { dependencies } = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
    for (const name of Object.keys(dependencies)) {
        assert.ok(parts.includes(`\`${name}\``), `${name} is missing`);
        const folder = join('node_modules', name);
        const file = readdirSync(join(root, folder)).find((entry) => /^licen[cs]e/i.test(entry));
        assert.ok(file, name);
        // The Apache text names an example instead of a holder.
        for (const line of read(join(folder, file)).split('\n').filter((entry) => /^Copyright \(c\)/i.test(entry.trim()))) assert.ok(parts.includes(line.trim()), `${name}: ${line}`);
    }
    assert.ok(existsSync(join(root, 'node_modules/@mediapipe/tasks-vision/NOTICE')));
});
