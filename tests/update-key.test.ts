import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { isSealed } from '../src/main/app/seal.ts';

const root = resolve(import.meta.dirname, '..');
let folder = '';
before(() => (folder = realpathSync(mkdtempSync(join(tmpdir(), 'voer-key-')))));
after(() => rmSync(folder, { recursive: true, force: true }));

const EMPTY = 'export const UPDATE_KEYS: readonly string[] = [];\n';

/** A copy of the repo with a `gh` and an `op` that only write down what they get. */
function scene(name: string, { ghFails = false } = {}) {
    const place = join(folder, name);
    const bin = join(place, 'bin');
    for (const path of [bin, join(place, 'scripts'), join(place, 'src/shared')]) mkdirSync(path, { recursive: true });
    cpSync(join(root, 'scripts/make-update-key.mjs'), join(place, 'scripts/make-update-key.mjs'));
    writeFileSync(join(place, 'src/shared/update-keys.ts'), EMPTY);
    for (const tool of ['gh', 'op']) writeFileSync(join(bin, tool), `#!/bin/sh\ncase "$1" in auth|vault) exit 0;; esac\necho "$*" >> "${place}/${tool}.args"\ncat > "${place}/${tool}.input"\n${tool === 'gh' && ghFails ? `cat "${place}/gh.input" >&2; exit 1` : ''}\n`, { mode: 0o755 });
    const run = (...args: string[]) => spawnSync(process.execPath, [join(place, 'scripts/make-update-key.mjs'), ...args], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:/usr/bin:/bin` } });
    const read = (file: string) => readFileSync(join(place, file), 'utf8');
    return { run, read };
}

test('Key for updates: the private part reaches 1Password and GitHub, but neither the screen nor a command line nor the repo', () => {
    const { run, read } = scene('gut');
    const { status, stdout, stderr } = run();
    assert.equal(status, 0, stderr);
    const secret = read('gh.input');
    assert.match(secret, /^MC4CAQAwBQYDK2VwBCIEI[A-Za-z0-9+/]+=*$/);
    assert.ok(read('op.input').includes(secret));
    assert.match(read('gh.args'), /^secret set UPDATE_SIGNING_KEY --env release --repo Chio-Studios\/voer$/m);
    for (const text of [stdout, stderr, read('gh.args'), read('op.args'), read('src/shared/update-keys.ts')]) assert.equal(text.includes(secret), false);
    const [, open = ''] = /\['([^']+)'\]/.exec(read('src/shared/update-keys.ts')) ?? [];
    assert.match(open, /^MCowBQYDK2VwAyEA/);
    assert.equal(run().status, 1);
    assert.equal(read('gh.input'), secret);
});

test('Key for updates: if GitHub refuses, the repo stays as it was and the key is not in the message', () => {
    const { run, read } = scene('schlecht', { ghFails: true });
    const { status, stdout, stderr } = run();
    assert.equal(status, 1);
    assert.equal(read('src/shared/update-keys.ts'), EMPTY);
    assert.equal((stdout + stderr).includes(read('gh.input')), false);
});

test('Sealing a release: only with a known key, both files there, and the app accepts it', async () => {
    const { sealFolder } = (await import('../scripts/seal-update.mjs' as string)) as { sealFolder: (folder: string, secret: string | undefined, version: string, keys: string[]) => void };
    const place = join(folder, 'dateien');
    mkdirSync(place);
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const open = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    const secret = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
    const zip = 'Voer-1.2.0-windows-x64.zip';
    writeFileSync(join(place, zip), 'zip');
    assert.throws(() => sealFolder(place, secret, '1.2.0', [open]), /Expected only the setup/);
    writeFileSync(join(place, 'Voer-1.2.0-windows-x64-setup.exe'), 'setup');
    assert.throws(() => sealFolder(place, undefined, '1.2.0', [open]), /missing/);
    assert.throws(() => sealFolder(place, secret, '1.2.0', []), /not in src/);
    assert.throws(() => sealFolder(place, secret, '1.3.0', [open]), /Expected only the setup/);
    // Something slipped in would end up in the release beside the files for the Mac.
    writeFileSync(join(place, 'Voer-1.2.0-arm64.dmg'), 'fremd');
    assert.throws(() => sealFolder(place, secret, '1.2.0', [open]), /found: .*arm64\.dmg/);
    rmSync(join(place, 'Voer-1.2.0-arm64.dmg'));
    sealFolder(place, secret, '1.2.0', [open]);
    const sha256 = createHash('sha256').update('zip').digest('hex');
    assert.equal(isSealed({ version: '1.2.0', file: zip, sha256 }, readFileSync(join(place, `${zip}.sig`), 'utf8'), [open]), true);
    assert.match(readFileSync(join(place, 'SHA256SUMS-windows.txt'), 'utf8'), new RegExp(`^${sha256}  ${zip}$`, 'm'));
});

test('Sealing a release: no build for checks, no other commit, no open fuses', async () => {
    const { checkContent } = (await import('../scripts/seal-update.mjs' as string)) as { checkContent: (content: object, fuses: object, wanted: object) => void };
    const wanted = { version: '1.2.0', commit: 'abc' };
    const off = { RunAsNode: false, NodeOptions: false, NodeCliInspect: false };
    checkContent(wanted, off, wanted);
    for (const more of [{ version: '1.1.0' }, { commit: 'x' }, { isDebuggable: true }, { source: '/x' }]) assert.throws(() => checkContent({ ...wanted, ...more }, off, wanted));
    assert.throws(() => checkContent(wanted, { ...off, RunAsNode: true }, wanted), /RunAsNode/);
});
