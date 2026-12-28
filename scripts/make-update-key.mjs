/*
 * Creates the key that seals updates for Windows, once: node scripts/make-update-key.mjs
 * The private part goes to 1Password and straight to GitHub, as UPDATE_SIGNING_KEY in the protected environment “release”. It is never
 * shown, never on a command line and never in a file. Only the public part is written, to src/shared/update-keys.ts, and gets committed.
 * Without the copy in 1Password a lost secret on GitHub would mean: everybody has to install Vör by hand once more.
 * Needs `gh` and `op`, both signed in. With --without-backup only `gh`.
 * Only for the first key. A second one must not simply replace the secret: installed apps only know the first, so the release that brings
 * the new public key still has to be sealed with the old one.
 */
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REPO = 'Chio-Studios/voer';
const NAME = 'UPDATE_SIGNING_KEY';
const path = resolve(import.meta.dirname, '../src/shared/update-keys.ts');
const source = readFileSync(path, 'utf8');
const list = /(UPDATE_KEYS: readonly string\[\] = \[)([^\]]*)(\];)/;
const known = list.exec(source)?.[2]?.trim();

const stop = (text) => {
    console.error(text);
    process.exit(1);
};
if (known === undefined) stop('src/shared/update-keys.ts looks different than expected.');
if (known) stop('There already is a key. Replacing it would lock out everybody who has Vör, see the top of this script.');

/** The secret only goes through the input, other programs can read command lines. Answers of the programs are not shown on success. */
function hand(command, args, input, secret) {
    // Through cat, because op only reads a real pipe and Node hands over a socket.
    const { status, error, stderr } = spawnSync('/bin/sh', ['-c', 'cat | "$0" "$@"', command, ...args], { input, encoding: 'utf8' });
    if (error || status !== 0) stop(`${command} did not work, nothing was changed in the repo: ${error?.message ?? stderr.replaceAll(input, '…').replaceAll(secret, '…').trim()}`);
}

for (const [command, args] of [['gh', ['auth', 'status']], ...(process.argv.includes('--without-backup') ? [] : [['op', ['vault', 'list']]])]) {
    if (spawnSync(command, args, { stdio: 'ignore' }).status !== 0) stop(`Please sign in first: ${command === 'gh' ? 'gh auth login' : 'eval $(op signin)'}`);
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const secret = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const open = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

if (!process.argv.includes('--without-backup')) {
    const note = { title: 'Vör update signing key (Windows)', category: 'SECURE_NOTE', fields: [{ id: 'notesPlain', type: 'STRING', purpose: 'NOTES', label: 'notesPlain', value: `Secret ${NAME} of ${REPO}, environment release. Public part: ${open}` }, { id: 'key', type: 'CONCEALED', label: 'private key', value: secret }] };
    hand('op', ['item', 'create', '-'], JSON.stringify(note), secret);
}
hand('gh', ['secret', 'set', NAME, '--env', 'release', '--repo', REPO], secret, secret);
writeFileSync(path, source.replace(list, (_all, start, _before, end) => `${start}'${open}'${end}`));
console.log(`Done. The private part is ${process.argv.includes('--without-backup') ? '' : 'in 1Password and '}on GitHub, the public one in src/shared/update-keys.ts. Please commit that file.`);
