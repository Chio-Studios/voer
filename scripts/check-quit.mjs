/*
 * Quits the real app on Windows the way the setup and an update do, without and with an open terminal: `pnpm build`, then
 * `node scripts/check-quit.mjs`. Starts it from the source folder, with a throwaway data folder.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const electron = createRequire(import.meta.url)('electron');
const root = resolve(import.meta.dirname, '..');
const WITHIN = 30;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const isAlive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
};

async function connect(port) {
    for (let round = 0; round < 80; round++, await sleep(500)) {
        const pages = await fetch(`http://127.0.0.1:${port}/json`).then((answer) => answer.json(), () => []);
        const page = pages.find((entry) => entry.type === 'page' && entry.url.includes('index.html'));
        if (!page) continue;
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((done) => (socket.onopen = done));
        const waiting = new Map();
        let last = 0;
        socket.onmessage = ({ data }) => {
            const { id, result } = JSON.parse(data);
            waiting.get(id)?.(result);
        };
        const ask = (expression) => new Promise((done, fail) => {
            waiting.set(++last, (result) => (result?.exceptionDetails ? fail(new Error(result.exceptionDetails.exception?.description ?? 'error')) : done(result?.result?.value)));
            socket.send(JSON.stringify({ id: last, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
        });
        return { ask, close: () => socket.close() };
    }
    throw new Error('The app does not answer.');
}

async function play(name, port, { hasTerminal, isStarted = true, isConnected = true }) {
    const work = mkdtempSync(join(tmpdir(), 'voer-quit-'));
    const data = join(work, 'data');
    mkdirSync(data);
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ isSetUp: isStarted, masterAutostart: false, masterRemote: false, updateCheck: false, issueAlerts: false, sound: false, workspace: work, projectRoots: [], knowledgeRoots: [], ownerName: 'Kim' }));
    const env = { ...process.env, VOER_DATA: data };
    const app = spawn(electron, [root, `--remote-debugging-port=${port}`, '--mute-audio'], { env, stdio: 'ignore' });
    try {
        const { ask, close } = await connect(port);
        await sleep(3000);
        if (hasTerminal) {
            const id = await ask(`workspace.request('newTerminal', { kind: 'shell' }).then(async (made) => (await workspace.request('startTerminal', made.id, 100, 30), made.id))`);
            for (let round = 0; round < 60 && !(await ask(`workspace.request('consoleOutput', 'terminal', '${id}')`)).includes('PS '); round++) await sleep(500);
        }
        if (!isConnected) close();
        const begun = Date.now();
        const asked = spawnSync(electron, [root, '--quit-now'], { env, timeout: WITHIN * 1000 });
        while (isAlive(app.pid) && Date.now() - begun < WITHIN * 1000) await sleep(100);
        const isGone = !isAlive(app.pid);
        console.log(`${isGone ? 'ok    ' : 'FAILED'} ${name}: ${isGone ? `ended after ${Date.now() - begun} ms` : 'still running'}, answer ${asked.status}`);
        const log = join(data, 'quit.log');
        console.log(existsSync(log) ? readFileSync(log, 'utf8').replace(/^/gm, '       ') : '       no log');
        if (!isGone && process.platform === 'win32') console.log(execFileSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq ${app.pid} -or $_.ParentProcessId -eq ${app.pid} } | ForEach-Object { '       ' + $_.ProcessId + ' ' + $_.ParentProcessId + ' ' + $_.Name + ' ' + ([string]$_.CommandLine).Substring(0, [Math]::Min(120, ([string]$_.CommandLine).Length)) }`], { encoding: 'utf8' }));
        return isGone;
    } finally {
        if (process.platform === 'win32') spawnSync('taskkill.exe', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' });
        else app.kill();
        rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    }
}

const ways = [
    ['nothing started yet', { hasTerminal: false, isStarted: false }],
    ['without a terminal', { hasTerminal: false }],
    ['with a terminal', { hasTerminal: true }],
    ['with a terminal, nobody watching through the debug port', { hasTerminal: true, isConnected: false }],
];
const results = await Promise.all(ways.map(([name, way], index) => play(name, 9451 + index, way).catch((error) => (console.log(`FAILED ${name}: ${error.stack}`), false))));
process.exit(results.every(Boolean) ? 0 : 1);
