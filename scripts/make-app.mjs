/*
 * Builds release.noindex/Voer.app from the project's Electron: own name, own icon, signed locally.
 * With --install the app also lands in ~/Applications. With --public the package does not name the source folder,
 * which contains the user name; updating from the source folder is then not possible. Only with --debuggable the app
 * can be controlled through --remote-debugging-port, for checks of the finished package, and --out=<folder> puts it somewhere else than release.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setFuses } from './fuses.mjs';
import { signApp } from './sign.mjs';

const NAME = 'Voer';
const SHOWN = 'Vör';
const ID = 'de.chio-studios.voer';

const isPublic = process.argv.includes('--public');
const isDebuggable = process.argv.includes('--debuggable');
const out = process.argv.find((entry) => entry.startsWith('--out='))?.slice('--out='.length);

const root = resolve(import.meta.dirname, '..');
// The search of macOS skips folders with this ending, otherwise the app would show up twice.
const folder = out ? resolve(out) : join(root, 'release.noindex');
const app = join(folder, `${NAME}.app`);
const contents = join(app, 'Contents');
const resources = join(contents, 'Resources');
const { version, main, type } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
const run = (command, ...args) => execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
const setPlist = (path, entries) => {
    for (const [key, value] of Object.entries(entries)) run('plutil', '-replace', key, typeof value === 'boolean' ? '-bool' : '-string', typeof value === 'boolean' ? (value ? 'YES' : 'NO') : value, path);
};

/** Electron looks for its helpers under the name of the app. */
function renameHelpers() {
    const frameworks = join(contents, 'Frameworks');
    for (const kind of ['', 'GPU', 'Plugin', 'Renderer']) {
        const [old, own] = ['Electron', NAME].map((name) => `${name} Helper${kind ? ` (${kind})` : ''}`);
        const bundle = join(frameworks, `${own}.app`);
        renameSync(join(frameworks, `${old}.app`), bundle);
        renameSync(join(bundle, 'Contents/MacOS', old), join(bundle, 'Contents/MacOS', own));
        setPlist(join(bundle, 'Contents/Info.plist'), { CFBundleName: own, CFBundleDisplayName: own, CFBundleExecutable: own, CFBundleIdentifier: `${ID}.helper${kind ? `.${kind.toLowerCase()}` : ''}` });
    }
}

rmSync(out ? app : folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
run('cp', '-R', join(realpathSync(join(root, 'node_modules/electron')), 'dist/Electron.app'), app);
renameSync(join(contents, 'MacOS/Electron'), join(contents, 'MacOS', NAME));
renameHelpers();

const code = join(resources, 'app');
mkdirSync(join(code, 'node_modules'), { recursive: true });
cpSync(join(root, 'dist'), join(code, 'dist'), { recursive: true });
writeFileSync(join(code, 'package.json'), JSON.stringify({ name: 'voer', productName: NAME, version, main, type, commit, ...(isPublic ? {} : { source: root }), ...(isDebuggable ? { isDebuggable } : {}) }));
const pty = realpathSync(join(root, 'node_modules/node-pty'));
for (const part of ['lib', 'package.json', 'LICENSE', `prebuilds/darwin-${process.arch}`]) cpSync(join(pty, part), join(code, 'node_modules/node-pty', part), { recursive: true });
for (const name of ['LICENSE', 'NOTICE', 'LICENSES.md']) cpSync(join(root, name), join(code, name));
for (const name of ['LICENSE', 'NOTICE']) cpSync(join(realpathSync(join(root, 'node_modules/@mediapipe/tasks-vision')), name), join(code, 'licenses/mediapipe', name));
for (const name of ['LICENSE', 'LICENSES.chromium.html']) cpSync(join(realpathSync(join(root, 'node_modules/electron')), 'dist', name), join(code, 'licenses/electron', name));
rmSync(join(resources, 'default_app.asar'), { force: true });

const icons = join(mkdtempSync(join(tmpdir(), 'voer-icon-')), 'icon.iconset');
mkdirSync(icons);
for (const size of [16, 32, 128, 256, 512]) for (const scale of [1, 2]) run('sips', '-z', String(size * scale), String(size * scale), join(root, `assets/icons/mask${size * scale > 64 ? '' : '-small'}.png`), '--out', join(icons, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`));
run('iconutil', '-c', 'icns', icons, '-o', join(resources, 'electron.icns'));

const plist = join(contents, 'Info.plist');
const FOR_PAGES = 'Vör itself does not use this. A page in the preview has asked for it.';
setPlist(plist, {
    CFBundleName: NAME,
    // The Finder only shows a translated name if this one matches the file.
    CFBundleDisplayName: NAME,
    LSHasLocalizedDisplayName: true,
    CFBundleExecutable: NAME,
    CFBundleIdentifier: ID,
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    NSHumanReadableCopyright: 'Copyright Chio Studios Inh. Florian Chiorean',
    NSMicrophoneUsageDescription: 'For programs in the terminal, for example dictation in Claude Code. Vör itself does not listen.',
    NSAppleEventsUsageDescription: 'For programs in the terminal, for example when Claude controls another program with osascript.',
    // What Claude and the shells start counts for macOS as this app, so it needs the reason when it asks for the local network.
    NSLocalNetworkUsageDescription: 'For your own devices, if you connect them with Vör, and for programs in the terminal, for example SSH to another computer.',
    NSCameraUsageDescription: 'For hand control. The picture is only analyzed on this Mac and never saved.',
    // Without this entry macOS does not offer an iPhone as a camera.
    NSCameraUseContinuityCameraDeviceType: true,
    ...Object.fromEntries(['NSAudioCapture', 'NSBluetoothAlways', 'NSBluetoothPeripheral'].map((what) => [`${what}UsageDescription`, FOR_PAGES])),
});
run('plutil', '-remove', 'ElectronAsarIntegrity', plist);
const translated = { en: [], de: ['NSCameraUsageDescription = "Für die Handsteuerung. Das Bild wird nur auf diesem Mac ausgewertet und nie gespeichert.";', 'NSMicrophoneUsageDescription = "Für Programme im Terminal, zum Beispiel das Diktieren in Claude Code. Vör selbst hört nicht zu.";', 'NSAppleEventsUsageDescription = "Für Programme im Terminal, zum Beispiel wenn Claude mit osascript ein anderes Programm steuert.";', 'NSLocalNetworkUsageDescription = "Für deine eigenen Geräte, wenn du sie mit Vör verbindest, und für Programme im Terminal, zum Beispiel SSH zu einem anderen Rechner.";'] };
for (const [language, lines] of Object.entries(translated)) {
    mkdirSync(join(resources, `${language}.lproj`), { recursive: true });
    writeFileSync(join(resources, `${language}.lproj/InfoPlist.strings`), `${[`CFBundleDisplayName = "${SHOWN}";`, ...lines].join('\n')}\n`);
}
setFuses(app);
const identity = signApp(app, { isTimed: isPublic && !isDebuggable });
console.log(`${app}, signed ${identity === '-' ? 'without a certificate' : `with ${identity.slice(0, 8)}`}`);

if (process.argv.includes('--install')) {
    const target = join(homedir(), `Applications/${NAME}.app`);
    mkdirSync(join(homedir(), 'Applications'), { recursive: true });
    if (existsSync(target)) rmSync(target, { recursive: true });
    run('cp', '-R', app, target);
    console.log(target);
}
