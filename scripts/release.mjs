/*
 * Builds what people download: signed, checked by Apple, as DMG and ZIP with checksums in release.noindex/upload.
 *   node scripts/release.mjs                everything
 *   node scripts/release.mjs --no-notary    without Apple, only for trying things out
 *   node scripts/release.mjs --app=<path>   takes an app that `make-app.mjs --public` has built before; needs no installed package
 * Access to Apple: APPLE_API_KEY_PATH, APPLE_API_KEY_ID and APPLE_API_ISSUER, otherwise the profile from the keychain
 * (`xcrun notarytool store-credentials voer-notary`). Nothing is uploaded or published here.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { readFuses } from './fuses.mjs';
import { findIdentity, signApp } from './sign.mjs';

const TEAM = '6CDFVV2ZX7';
const root = resolve(import.meta.dirname, '..');
const given = process.argv.find((entry) => entry.startsWith('--app='))?.slice('--app='.length);
const app = given ? resolve(given) : join(root, 'release.noindex/Voer.app');
const upload = join(root, 'release.noindex/upload');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const name = `Voer-${version}-${process.arch}`;
const isChecked = !process.argv.includes('--no-notary');

const say = (text) => console.log(`\n== ${text}`);
const run = (command, ...args) => execFileSync(command, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
const read = (command, ...args) => execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function access() {
    const { APPLE_API_KEY_PATH: key, APPLE_API_KEY_ID: id, APPLE_API_ISSUER: issuer, VOER_NOTARY_PROFILE: profile = 'voer-notary' } = process.env;
    return key && id && issuer ? ['--key', key, '--key-id', id, '--issuer', issuer] : ['--keychain-profile', profile];
}

/** Apple looks at the file for a few minutes. If something is wrong, only the log says what. */
function notarize(path) {
    if (!isChecked) return;
    const { id, status } = JSON.parse(read('/usr/bin/xcrun', 'notarytool', 'submit', path, ...access(), '--wait', '--output-format', 'json'));
    console.log(`${basename(path)}: ${status} (${id})`);
    if (status !== 'Accepted') throw new Error(read('/usr/bin/xcrun', 'notarytool', 'log', id, ...access()));
}
const staple = (path) => isChecked && run('/usr/bin/xcrun', 'stapler', 'staple', '-q', path);

function checkPackage() {
    run('/usr/bin/codesign', '--verify', '--deep', '--strict', `-R=anchor apple generic and certificate leaf[subject.OU] = "${TEAM}"`, app);
    const open = Object.entries(readFuses(app)).filter(([fuse, isOn]) => isOn && ['RunAsNode', 'NodeOptions', 'NodeCliInspect'].includes(fuse));
    if (open.length > 0) throw new Error(`Fuses are still on: ${open.map(([fuse]) => fuse).join(', ')}`);
    const { source, isDebuggable, commit } = JSON.parse(readFileSync(join(app, 'Contents/Resources/app/package.json'), 'utf8'));
    if (source || isDebuggable) throw new Error('This is a build for this Mac, not for others.');
    if (commit !== read('git', 'rev-parse', 'HEAD').trim()) throw new Error('The package is not the last commit.');
    run(process.execPath, 'scripts/check-public.mjs', app);
}

function buildImage(path) {
    const folder = mkdtempSync(join(tmpdir(), 'voer-image-'));
    try {
        run('/bin/cp', '-R', app, folder);
        symlinkSync('/Applications', join(folder, 'Applications'));
        run('/usr/bin/hdiutil', 'create', '-quiet', '-volname', 'Vör', '-srcfolder', folder, '-fs', 'APFS', '-format', 'ULFO', '-ov', path);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
    run('/usr/bin/codesign', '--timestamp', '--sign', findIdentity(), path);
}

/** The section of this version from the changelog. Without one there is no release. */
const notes = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').split(/^## /m).find((section) => section.startsWith(`${version}\n`))?.slice(version.length).trim();
if (!notes) throw new Error(`CHANGELOG.md says nothing about ${version}.`);
if (read('git', 'status', '--porcelain').trim() !== '') throw new Error('There are changes that are not committed.');
say('Check what would become public');
run(process.execPath, 'scripts/check-public.mjs');
say(`${given ? 'Sign' : 'Build'} ${name}`);
if (given) signApp(app, { isTimed: true });
else run('pnpm', 'app', '--public');
checkPackage();
rmSync(upload, { recursive: true, force: true });
mkdirSync(upload, { recursive: true });

const zip = join(upload, `${name}.zip`);
const pack = () => run('/usr/bin/ditto', '-c', '-k', '--keepParent', app, zip);
say('App');
pack();
notarize(zip);
staple(app);
// The confirmation is in the app now, so it is packed once more.
pack();

say('Image');
const image = join(upload, `${name}.dmg`);
buildImage(image);
notarize(image);
staple(image);
if (isChecked) {
    run('/usr/sbin/spctl', '--assess', '--type', 'execute', '--verbose', app);
    run('/usr/sbin/spctl', '--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose', image);
}

const sums = [image, zip].map((path) => `${createHash('sha256').update(readFileSync(path)).digest('hex')}  ${basename(path)}`);
writeFileSync(join(upload, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
writeFileSync(join(upload, 'NOTES.md'), `${notes}\n`);
say(`Done, in ${upload}`);
console.log(sums.join('\n'));
