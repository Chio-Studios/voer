/*
 * Seals the archive for Windows updates: node scripts/seal-update.mjs <folder>
 * The private key comes from UPDATE_SIGNING_KEY and only exists in the protected environment “release”. It has to belong to a key in
 * src/shared/update-keys.ts, otherwise nobody could install the release. Needs no installed package.
 */
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isSealed, sealText } from '../src/main/app/seal.ts';
import { UPDATE_KEYS } from '../src/shared/update-keys.ts';

export function sealFolder(folder, secret, version, keys = UPDATE_KEYS) {
    if (!secret) throw new Error('UPDATE_SIGNING_KEY is missing.');
    const key = createPrivateKey({ key: Buffer.from(secret, 'base64'), format: 'der', type: 'pkcs8' });
    if (!keys.includes(createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64'))) throw new Error('This key is not in src/shared/update-keys.ts.');
    const names = readdirSync(folder).filter((name) => /^Voer-.*-windows-x64(?:\.zip|-setup\.exe)$/.test(name)).sort();
    const file = `Voer-${version}-windows-x64.zip`;
    if (names.length !== 2 || !names.includes(file) || !names.includes(`Voer-${version}-windows-x64-setup.exe`)) throw new Error(`Expected the setup and ${file}, found: ${names.join(', ')}`);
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
    sealFolder(resolve(process.argv[2] ?? 'release.noindex/upload-windows'), secret, version);
    console.log('sealed');
}
