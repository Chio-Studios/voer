/*
 * Tries setup and updates on a real Windows, without a release: installs, starts, updates, goes back from a broken version and uninstalls.
 *   pnpm build
 *   node scripts/make-windows.mjs --debuggable
 *   node scripts/make-setup.mjs
 *   node scripts/check-windows.mjs [--keep]      with --keep it stays installed at the end
 * Everything is in a throwaway folder with a data folder of its own. An installed Vör is never touched: then this refuses to run.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sealText } from '../src/main/app/seal.ts';

if (process.platform !== 'win32') throw new Error('Only on Windows.');
const ENTRY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{6E0C7E0B-52C5-4E0B-9C1E-6B8B1B0A9D37}_is1';
const reg = (...args) => spawnSync('reg.exe', args, { encoding: 'utf8' });
if (reg('query', ENTRY).status === 0) throw new Error('Vör is installed here. Please uninstall it first, this check needs its place in the list of programs.');

const root = resolve(import.meta.dirname, '..');
const built = join(root, 'release.noindex/Voer-windows/Voer');
const { version: first, isDebuggable } = JSON.parse(readFileSync(join(built, 'resources/app/package.json'), 'utf8'));
if (!isDebuggable) throw new Error('Please build with: node scripts/make-windows.mjs --debuggable');
const setup = join(root, `release.noindex/upload-windows/Voer-${first}-windows-x64-setup.exe`);
const [GOOD, BROKEN, DEAD] = ['99.0.0', '99.1.0', '99.2.0'];
const PORT = 9447;

const work = mkdtempSync(join(tmpdir(), 'voer-check-'));
const place = join(work, 'installed');
const app = join(place, 'voer-program');
const program = join(app, 'Voer.exe');
const data = join(work, 'data');
const link = join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Vör.lnk');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const versionIn = () => JSON.parse(readFileSync(join(app, 'resources/app/package.json'), 'utf8')).version;

let failed = 0;
function check(what, isGood, answer = '') {
    if (!isGood) failed++;
    console.log(`${isGood ? 'ok    ' : 'FAILED'} ${what}${isGood ? '' : `\n       ${String(answer).slice(0, 1500)}`}`);
}
async function until(what, look, seconds) {
    for (let waited = 0; waited < seconds; waited++, await sleep(1000)) if (await Promise.resolve().then(look).catch(() => false)) return check(what, true);
    check(what, false, ['switch/switch.log', 'quit.log'].map((name) => join(data, name)).filter(existsSync).map((path) => readFileSync(path, 'utf8')).join('\n') || 'no log');
}

/** Programs from the test folder that still run. */
const running = () => spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { [string]$_.ExecutablePath -like '*voer-check-*' } | ForEach-Object { [string]$_.ProcessId + ' ' + $_.CommandLine }`], { encoding: 'utf8' }).stdout.trim();

/** A server that answers like GitHub. */
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const answers = new Map();
const server = createServer((request, response) => {
    const answer = answers.get(request.url);
    response.writeHead(answer === undefined ? 404 : 200, answer === undefined ? {} : { 'content-length': Buffer.byteLength(answer) }).end(answer);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

/** `broken` can do the swap but does not start afterwards, `dead` cannot do anything. */
function publish(version, { fault, seal } = {}) {
    const folder = join(work, `make-${version}`);
    const copy = join(folder, 'Voer');
    cpSync(built, copy, { recursive: true });
    const path = join(copy, 'resources/app/package.json');
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, 'utf8')), version, ...(fault ? { main: `dist/main/${fault}.js` } : {}) }));
    if (fault === 'broken') writeFileSync(join(copy, 'resources/app/dist/main/broken.js'), `if (!process.argv.some((entry) => entry.startsWith('--swap='))) throw new Error('Broken on purpose');\nawait import('./index.js');\n`);
    const file = `Voer-${version}-windows-x64.zip`;
    execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-cf', join(folder, file), '-C', folder, 'Voer']);
    const archive = readFileSync(join(folder, file));
    rmSync(folder, { recursive: true, force: true });
    const sha256 = createHash('sha256').update(archive).digest('hex');
    const at = `/Chio-Studios/voer/releases/download/v${version}/`;
    answers.set(at + file, archive);
    answers.set(`${at}SHA256SUMS.txt`, `${sha256}  ${file}\n`);
    answers.set(`${at}${file}.sig`, seal ?? sign(null, Buffer.from(sealText({ version, file, sha256 })), privateKey).toString('base64'));
    answers.set('/repos/Chio-Studios/voer/releases/latest', JSON.stringify({ tag_name: `v${version}`, body: '- Test', html_url: `${origin}/Chio-Studios/voer/releases/tag/v${version}`, assets: [file, 'SHA256SUMS.txt', `${file}.sig`].map((name) => ({ name, browser_download_url: `${origin}${at}${name}` })) }));
}

const env = { ...process.env, VOER_DATA: data, VOER_GITHUB: origin, VOER_UPDATE_KEY: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') };

/** Starts the installed app and returns a way to ask its interface. */
async function start() {
    spawn(program, [`--remote-debugging-port=${PORT}`, '--mute-audio'], { env, detached: true, stdio: 'ignore', cwd: place }).unref();
    for (let round = 0; round < 120; round++, await sleep(500)) {
        const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((answer) => answer.json(), () => []);
        const page = pages.find((entry) => entry.type === 'page' && entry.url.includes('index.html'));
        if (!page) continue;
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((done) => (socket.onopen = done));
        const waiting = new Map();
        let last = 0;
        socket.onmessage = ({ data: message }) => {
            const { id, result } = JSON.parse(message);
            waiting.get(id)?.(result);
        };
        await sleep(3000);
        return (expression) => new Promise((done, fail) => {
            waiting.set(++last, (result) => (result?.exceptionDetails ? fail(new Error(result.exceptionDetails.exception?.description ?? 'error')) : done(result?.result?.value)));
            socket.send(JSON.stringify({ id: last, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
        });
    }
    throw new Error('The app does not answer.');
}

const quit = () => spawnSync(program, ['--quit-now'], { env, timeout: 200_000 }).status;
const load = async (ask) => {
    await ask(`workspace.request('lookForUpdate')`);
    await ask(`workspace.request('downloadUpdate')`);
    return ask(`workspace.request('updateState')`);
};

try {
    mkdirSync(data);
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ isSetUp: true, masterAutostart: false, masterRemote: false, updateCheck: false, issueAlerts: false, sound: false, workspace: work, projectRoots: [], knowledgeRoots: [], ownerName: 'Kim' }));
    const installed = spawnSync(setup, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', `/DIR=${place}`, `/LOG=${join(work, 'setup.log')}`]);
    check('Setup: installs without questions', installed.status === 0 && existsSync(program), installed.status);
    check('Setup: start menu and list of programs', existsSync(link) && reg('query', ENTRY, '/v', 'DisplayVersion').stdout.includes(first), reg('query', ENTRY).stdout);

    let ask = await start();
    const { version } = await ask(`workspace.request('updateState')`);
    check('App: starts in the installed version', version === first, version);
    const terminal = await ask(`workspace.request('newTerminal', { kind: 'shell' }).then(async ({ id }) => (await workspace.request('startTerminal', id, 100, 30), id))`);
    const output = () => ask(`workspace.request('consoleOutput', 'terminal', '${terminal}')`);
    await until('Terminal: PowerShell is there', async () => (await output()).includes('PS '), 60);
    await ask(`workspace.write('${terminal}', 'Write-Output ("vo" + "er-" + (40 + 2))\\r')`);
    await until('Terminal: PowerShell answers', async () => (await output()).includes('voer-42'), 60);
    await until('Load: measured', () => ask(`workspace.request('snapshot').then(({ system }) => system !== null)`), 60);
    const { disks, problems } = await ask(`workspace.request('snapshot').then(({ system, problems }) => ({ disks: system?.disks, problems }))`);
    check('Load: drives are there', disks?.length > 0 && disks[0].total > 0, JSON.stringify(disks));
    check('Health: nothing about load, services or projects', !problems.some(({ id }) => ['system', 'services', 'projects'].includes(id)), JSON.stringify(problems));

    publish(GOOD, { seal: 'A'.repeat(86) + '==' });
    const refused = await load(ask);
    check('Update: a wrong seal is refused', refused.phase === 'failed', JSON.stringify(refused));
    publish(GOOD);
    const ready = await load(ask);
    check('Update: with our seal it is ready', ready.phase === 'built', JSON.stringify(ready));
    void ask(`workspace.request('applyUpdate', true)`).catch(() => undefined);
    await until('Update: the new version runs in the old place', () => versionIn() === GOOD && readFileSync(join(data, 'switch/switch.log'), 'utf8').includes('done, the new app is running'), 240);
    check('Update: the list of programs names it', reg('query', ENTRY, '/v', 'DisplayVersion').stdout.includes(GOOD));
    check('Quit: on request, and the answer comes after the end', quit() === 0 && running() === '', running());

    ask = await start();
    publish(DEAD, { fault: 'dead' });
    check('Update: a sealed version that cannot do anything loads', (await load(ask)).phase === 'built');
    await ask(`workspace.request('applyUpdate', true)`);
    await until('Update: it is given up, and the app here keeps running', async () => (await ask(`workspace.request('updateState')`)).phase === 'built' && versionIn() === GOOD, 150);
    await ask(`workspace.request('discardUpdate')`);

    publish(BROKEN, { fault: 'broken' });
    check('Update: a sealed but broken version loads', (await load(ask)).phase === 'built');
    void ask(`workspace.request('applyUpdate', true)`).catch(() => undefined);
    await until('Update: it does not start, the version before is back', () => readFileSync(join(data, 'switch/switch.log'), 'utf8').includes('old app restored') && versionIn() === GOOD, 400);
    check('Settings are still there', JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).ownerName === 'Kim');

    if (!process.argv.includes('--keep')) {
        // The setup only knows the usual data folder, so this one is ended here.
        quit();
        spawnSync(join(place, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']);
        await until('Uninstall: program, start menu and entry are gone', () => !existsSync(app) && !existsSync(link) && reg('query', ENTRY).status !== 0, 60);
        check('Uninstall: the data stays', existsSync(join(data, 'settings.json')));
    }
} catch (error) {
    check('Course', false, error?.stack ?? error);
} finally {
    if (existsSync(program) && !process.argv.includes('--keep')) quit();
    server.close();
    // What is left behind must not hide what has gone wrong before.
    if (!process.argv.includes('--keep')) {
        try {
            rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
        } catch (error) {
            check('Clean up: nothing holds files any more', false, `${error.message}\n${running()}`);
        }
    }
}
console.log(failed === 0 ? 'all fine' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
