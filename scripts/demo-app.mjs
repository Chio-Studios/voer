/* Starts the built app with made-up data in a throwaway folder and controls it. The installed one is not touched. */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { buildDemo } from './demo-data.mjs';

const electron = createRequire(import.meta.url)('electron');
export const root = resolve(import.meta.dirname, '..');
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function connect(port) {
    for (let round = 0; round < 60; round++, await sleep(500)) {
        const pages = await fetch(`http://127.0.0.1:${port}/json`).then((answer) => answer.json(), () => []);
        const page = pages.find((entry) => entry.type === 'page' && entry.url.includes('index.html'));
        if (!page) continue;
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((done) => (socket.onopen = done));
        const waiting = new Map();
        const listeners = new Map();
        let last = 0;
        socket.onmessage = ({ data }) => {
            const message = JSON.parse(data);
            if (message.method) return listeners.get(message.method)?.(message.params);
            waiting.get(message.id)?.(message.result ?? message);
            waiting.delete(message.id);
        };
        const send = (method, params = {}) =>
            new Promise((done) => {
                waiting.set(++last, done);
                socket.send(JSON.stringify({ id: last, method, params }));
            });
        return { send, on: (method, listener) => listeners.set(method, listener) };
    }
    throw new Error('The app does not answer.');
}

/** `work` gets everything needed to look at the app and to use it; afterwards nothing of it is left. */
export async function withDemo({ port, scale, shopPort = 4173 }, work) {
    const home = realpathSync(mkdtempSync('/tmp/demo-'));
    const data = join(home, 'data');
    const env = { HOME: home, VOER_DATA: data, PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: '/bin/zsh', LANG: 'en_GB.UTF-8', TMPDIR: '/tmp', USER: 'kim', VOER_HIDDEN: '1' };
    const children = [];
    try {
        const { open } = buildDemo(home);
        children.push(spawn(process.execPath, ['-e', `const fs = require('fs'), page = ${JSON.stringify(join(home, 'shop.html'))}; require('http').createServer((q, r) => (q.url === '/version' ? r.end(String(fs.statSync(page).mtimeMs)) : r.setHeader('content-type', 'text/html').end(fs.readFileSync(page)))).listen(${shopPort})`], { cwd: join(home, 'Developer/projects/studio/coffee-shop/main'), stdio: 'ignore' }));
        const app = spawn(electron, [root, `--remote-debugging-port=${port}`, '--mute-audio', '--use-mock-keychain', `--force-device-scale-factor=${scale}`], { env, stdio: 'ignore' });
        children.push(app);
        const { send, on } = await connect(port);
        const run = async (code) => {
            const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true });
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'Error on the page');
            return result.value;
        };
        const until = async (code) => {
            for (let round = 0; round < 60; round++, await sleep(150)) if (await run(code)) return;
            throw new Error(`Did not happen: ${code}`);
        };
        const click = async (selector, words) => {
            const isFound = await run(`(() => { const found = [...document.querySelectorAll(${JSON.stringify(selector)})].find((entry) => entry.getClientRects().length && entry.textContent.includes(${JSON.stringify(words)})); found?.click(); return !!found; })()`);
            if (!isFound) throw new Error(`Not found: ${selector} “${words}”`);
            await sleep(900);
        };
        /** What Claude would call in the first session. */
        const askApp = async (name, input) => {
            const { url, headers } = JSON.parse(readFileSync(join(data, `mcp/${open[0]}.json`), 'utf8')).mcpServers.voer;
            await fetch(url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
        };
        // With another scale than the app really has, preview and terminal are drawn in the wrong size.
        const resize = (size) => send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: scale, mobile: false });
        const closeModal = () => run(`document.querySelector('.veil [aria-label="Close"]')?.click()`);
        const showPanels = (panels) => run(`workspace.request('saveSettings', { panels: ${JSON.stringify({ steps: false, diff: true, preview: false, ...panels })} })`);
        /** Waits until sessions, GitHub and builds are on the map. */
        const settle = async (size) => {
            await resize(size);
            await until(`typeof workspace === 'object' && !!document.querySelector('.topbar')`);
            await run(`localStorage.setItem('overview-day', new Date().toLocaleDateString('sv'))`);
            for (const id of open) await run(`workspace.request('startTerminal', '${id}', 110, 45)`);
            await sleep(5000);
            await run(`workspace.request('refreshGitHub')`);
            await run(`workspace.request('refreshBuilds')`);
            await closeModal();
            await sleep(2000);
        };
        return await work({ send, on, run, until, click, askApp, resize, closeModal, showPanels, settle, open, shop: `http://localhost:${shopPort}/cart` });
    } finally {
        await Promise.all(children.map(async (child) => {
            if (child.exitCode !== null) return;
            const ended = new Promise((done) => child.once('exit', done));
            child.kill('SIGTERM');
            await Promise.race([ended, sleep(15_000).then(() => child.kill('SIGKILL'))]);
        }));
        rmSync(home, { recursive: true, force: true });
    }
}
