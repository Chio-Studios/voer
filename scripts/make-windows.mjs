/*
 * Builds release.noindex/Voer-windows/Voer: a folder with Voer.exe for Windows x64, to copy and start. Works on the Mac and on Windows.
 * scripts/make-setup.mjs makes the setup from it. There is no certificate, so Windows warns at the first start, and the file itself still has the icon of Electron.
 * The package never names the source folder. With --debuggable it can be controlled for checks, see make-app.mjs.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setFuses } from './fuses.mjs';

const NAME = 'Voer';
const TARGET = { platform: 'win32', arch: 'x64' };
const isDebuggable = process.argv.includes('--debuggable');

const root = resolve(import.meta.dirname, '..');
const outer = join(root, 'release.noindex', `${NAME}-windows`);
const app = join(outer, NAME);
const electron = realpathSync(join(root, 'node_modules/electron'));
const { version, main, type } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();

/** The same version as here, from the same place and with the checksums that came with it. */
async function download() {
    const { downloadArtifact } = await import(pathToFileURL(createRequire(join(electron, 'install.js')).resolve('@electron/get')).href);
    const read = (name) => JSON.parse(readFileSync(join(electron, name), 'utf8'));
    return downloadArtifact({ version: read('package.json').version, artifactName: 'electron', checksums: read('checksums.json'), ...TARGET });
}

const archive = await download();
rmSync(outer, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
if (process.platform === 'darwin') execFileSync('/usr/bin/ditto', ['-x', '-k', archive, app]);
else execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/tar.exe'), ['-xf', archive, '-C', app]);
renameSync(join(app, 'electron.exe'), join(app, `${NAME}.exe`));

const code = join(app, 'resources/app');
mkdirSync(join(code, 'node_modules'), { recursive: true });
cpSync(join(root, 'dist'), join(code, 'dist'), { recursive: true });
writeFileSync(join(code, 'package.json'), JSON.stringify({ name: 'voer', productName: NAME, version, main, type, commit, ...(isDebuggable ? { isDebuggable } : {}) }));
const pty = realpathSync(join(root, 'node_modules/node-pty'));
const prebuilt = `prebuilds/${TARGET.platform}-${TARGET.arch}`;
for (const part of ['lib', 'package.json', 'LICENSE', prebuilt]) cpSync(join(pty, part), join(code, 'node_modules/node-pty', part), { recursive: true, filter: (path) => !path.endsWith('.pdb') });
for (const name of ['LICENSE', 'NOTICE', 'LICENSES.md']) cpSync(join(root, name), join(code, name));
for (const name of ['LICENSE', 'NOTICE']) cpSync(join(realpathSync(join(root, 'node_modules/@mediapipe/tasks-vision')), name), join(code, 'licenses/mediapipe', name));
for (const name of ['LICENSE', 'LICENSES.chromium.html']) cpSync(join(app, name), join(code, 'licenses/electron', name));
rmSync(join(app, 'resources/default_app.asar'), { force: true });
setFuses(join(app, `${NAME}.exe`));
console.log(app);
