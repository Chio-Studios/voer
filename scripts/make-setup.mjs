/*
 * Builds the files for Windows in release.noindex/upload-windows: the setup and the archive for updates. Only on Windows, with Inno Setup 6.
 *   node scripts/make-setup.mjs            from release.noindex/Voer-windows/Voer, built before by `node scripts/make-windows.mjs`
 * For trying it out without a release: scripts/check-windows.mjs.
 * Nothing is signed here. The archive gets its seal from scripts/seal-update.mjs, the setup has no signature that Windows knows.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readFuses } from './fuses.mjs';

const root = resolve(import.meta.dirname, '..');
const app = join(root, 'release.noindex/Voer-windows/Voer');
const upload = join(root, 'release.noindex/upload-windows');
const { version, isDebuggable, source } = JSON.parse(readFileSync(join(app, 'resources/app/package.json'), 'utf8'));

// Such a build can be controlled from outside and accepts another key for updates.
if ((isDebuggable && process.env.GITHUB_REF_TYPE === 'tag') || source) throw new Error('This is a build for checks, not for others.');

const open = Object.entries(readFuses(join(app, 'Voer.exe'))).filter(([fuse, isOn]) => isOn && ['RunAsNode', 'NodeOptions', 'NodeCliInspect'].includes(fuse));
if (open.length > 0) throw new Error(`Fuses are still on: ${open.map(([fuse]) => fuse).join(', ')}`);

const compiler = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, `${process.env.LOCALAPPDATA}\\Programs`].map((folder) => join(folder ?? '', 'Inno Setup 6/ISCC.exe')).find(existsSync);
if (!compiler) throw new Error('Inno Setup 6 is missing: https://jrsoftware.org/isdl.php');

rmSync(upload, { recursive: true, force: true });
mkdirSync(upload, { recursive: true });
execFileSync(compiler, ['/Qp', join(root, 'scripts/setup.iss')], { stdio: 'inherit', env: { ...process.env, VOER_SETUP_VERSION: version, VOER_SETUP_SOURCE: app, VOER_SETUP_OUTPUT: upload } });
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/tar.exe'), ['-a', '-cf', join(upload, `Voer-${version}-windows-x64.zip`), '-C', join(app, '..'), 'Voer'], { stdio: 'inherit' });
console.log(upload);
