import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-public-'))));
after(() => rmSync(folder, { recursive: true, force: true }));

/** Put together only here, otherwise the check finds its own test. */
const join2 = (...parts: string[]) => parts.join('');

function check(name: string, content: string | Buffer) {
    const place = mkdtempSync(join(folder, 'fall-'));
    mkdirSync(place, { recursive: true });
    writeFileSync(join(place, name), content);
    const { status, stdout } = spawnSync(process.execPath, [resolve(import.meta.dirname, '../scripts/check-public.mjs'), place], { encoding: 'utf8' });
    return { isClean: status === 0, stdout };
}

function picture(kind: string, body: string): Buffer {
    const chunk = (type: string, data: Buffer) => {
        const length = Buffer.alloc(4);
        length.writeUInt32BE(data.length);
        return Buffer.concat([length, Buffer.from(type), data, Buffer.alloc(4)]);
    };
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk(kind, Buffer.from(body)), chunk('IEND', Buffer.alloc(0))]);
}

test('Check before publishing: finds keys, addresses, paths and picture data', () => {
    const cases: [string, string | Buffer, RegExp][] = [
        ['a.ts', join2('const x = "gh', 'p_', 'a'.repeat(36), '"'), /GitHub key/],
        ['b.pem', join2('-----BEGIN PRIVATE', ' KEY-----\n', 'A'.repeat(40)), /private key/],
        ['c.md', join2('Schreib an jemand', '@', 'firma.de'), /c\.md:1: mail address/],
        ['d.ts', join2('\n\nopen("/Us', 'ers/jemand/x")'), /d\.ts:3: home folder/],
        ['e.png', picture('tEXt', 'Author\0Jemand'), /picture metadata tEXt/],
        ['f.jpg', Buffer.from('\xff\xd8\xff\xe1\0\0Exif\0\0', 'latin1'), /picture metadata/],
    ];
    for (const [name, content, expected] of cases) {
        const { isClean, stdout } = check(name, content);
        assert.equal(isClean, false, name);
        assert.match(stdout, expected);
    }
});

test('Check before publishing: examples and usual things stay', () => {
    for (const [name, content] of [['a.ts', 'git@github.com:a/b.git kim@example.com /Users/f/x icon@2x.png'], ['b.png', picture('gAMA', 'xxxx')]] as const) {
        const { isClean, stdout } = check(name, content);
        assert.equal(isClean, true, stdout);
    }
});
