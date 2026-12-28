/*
 * Seals the archive for Windows updates: node scripts/seal-update.mjs <folder>
 * The private key comes from UPDATE_SIGNING_KEY and only exists in the protected environment “release”. It has to belong to a key in
 * src/shared/update-keys.ts, otherwise nobody could install the release. Needs no installed package.
 * The files come from a job that ran code of other packages. So nothing else may be in the folder, and what gets the seal has to be a
 * build for others from exactly this commit.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isSealed, sealText } from '../src/main/app/seal.ts';
import { UPDATE_KEYS } from '../src/shared/update-keys.ts';
import { readFuses } from './fuses.mjs';

/** The same as for the Mac: no build for checks, from this commit, without the switches that would let others in. */
export function checkContent({ version, commit, isDebuggable, source }, fuses, wanted) {
    if (version !== wanted.version || commit !== wanted.commit) throw new Error(`The archive holds ${version} from ${commit}, expected ${wanted.version} from ${wanted.commit}.`);
    if (isDebuggable || source) throw new Error('This is a build for checks, not for others.');
    const open = ['RunAsNode', 'NodeOptions', 'NodeCliInspect'].filter((fuse) => fuses[fuse] !== false);
    if (open.length > 0) throw new Error(`Fuses are still on: ${open.join(', ')}`);
}

function checkArchive(archive, wanted) {
    const place = mkdtempSync(join(tmpdir(), 'voer-seal-'));
    try {
        execFileSync('unzip', ['-q', archive, 'Voer/Voer.exe', 'Voer/resources/app/package.json', '-d', place]);
        checkContent(JSON.parse(readFileSync(join(place, 'Voer/resources/app/package.json'), 'utf8')), readFuses(join(place, 'Voer/Voer.exe')), wanted);
    } finally {
        rmSync(place, { recursive: true, force: true });
    }
}

export function sealFolder(folder, secret, version, keys = UPDATE_KEYS) {
    if (!secret) throw new Error('UPDATE_SIGNING_KEY is missing.');
    const key = createPrivateKey({ key: Buffer.from(secret, 'base64'), format: 'der', type: 'pkcs8' });
    if (!keys.includes(createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64'))) throw new Error('This key is not in src/shared/update-keys.ts.');
    const names = readdirSync(folder).sort();
    const file = `Voer-${version}-windows-x64.zip`;
    if (names.length !== 2 || !names.includes(file) || !names.includes(`Voer-${version}-windows-x64-setup.exe`)) throw new Error(`Expected only the setup and ${file}, found: ${names.join(', ')}`);
    const sums = names.map((name) => ({ name, sha256: createHash('sha256').update(readFileSync(join(folder, name))).digest('hex') }));
    const content = { version, file, sha256: sums.find(({ name }) => name === file)?.sha256 ?? '' };
    const seal = sign(null, Buffer.from(sealText(content)), key).toString('base64');
    if (!isSealed(content, seal, keys)) throw new Error('The app would not accept this seal.');
    writeFileSync(join(folder, `${file}.sig`), `${seal}\n`);
    writeFileSync(join(folder, 'SHA256SUMS-windows.txt'), sums.map(({ name, sha256 }) => `${sha256}  ${name}\n`).join(''));
}

if (process.argv[1] === import.meta.filename) {
    const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../package.json'), 'utf8'));
    const { UPDATE_SIGNING_KEY: secret } = process.env;
    delete process.env.UPDATE_SIGNING_KEY;
    const folder = resolve(process.argv[2] ?? 'release.noindex/upload-windows');
    checkArchive(join(folder, `Voer-${version}-windows-x64.zip`), { version, commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() });
    sealFolder(folder, secret, version);
    console.log('sealed');
}
