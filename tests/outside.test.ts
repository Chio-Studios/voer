import assert from 'node:assert/strict';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { OPENED, openOutside } from '../src/main/lib/outside.ts';

test('Browser: a check without a window only leaves a note, and nothing but web addresses gets through', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'outside-'));
    try {
        const opened: string[] = [];
        const open = async (url: string) => void opened.push(url);
        await openOutside('https://a.example/1', { isHidden: false, folder, open });
        await openOutside('file:///etc/hosts', { isHidden: false, folder, open });
        assert.deepEqual([opened, existsSync(join(folder, OPENED))], [['https://a.example/1'], false]);
        for (const url of ['https://a.example/2', 'javascript:alert(1)', 'https://a.example/3']) await openOutside(url, { isHidden: true, folder, open });
        assert.deepEqual([opened.length, readFileSync(join(folder, OPENED), 'utf8')], [1, 'https://a.example/2\nhttps://a.example/3\n']);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
});

test('Browser: there is only one way to it', () => {
    const files = globSync('src/main/**/*.ts').filter((file) => readFileSync(file, 'utf8').includes('shell.openExternal('));
    assert.deepEqual(files.map((file) => file.replaceAll('\\', '/')), ['src/main/app/browser.ts']);
});
