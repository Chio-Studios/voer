/*
 * Two real apps next to each other on this computer, invisible and with made-up data in throwaway folders.
 * For the checks of the devices, the installed app is not touched.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';
import { connect, root, sleep } from './demo-app.mjs';
import { buildDemo } from './demo-data.mjs';

const pictures = process.argv[2];
let failed = 0;
export function check(what, isGood, answer = '') {
    if (!isGood) failed++;
    console.log(`${isGood ? 'ok    ' : 'FAILED'} ${what}${isGood ? '' : `\n       ${JSON.stringify(answer).slice(0, 500)}`}`);
}

export const sides = [];

export async function start(name, debugPort, language) {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'voer-check-')));
    buildDemo(home, { language });
    const env = { HOME: home, VOER_DATA: join(home, 'data'), VOER_HIDDEN: '1', PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: '/bin/zsh', LANG: 'en_GB.UTF-8', TMPDIR: process.env.TMPDIR ?? '/tmp', USER: 'kim' };
    const side = { name, home };
    sides.push(side);
    side.open = async () => {
        side.app = spawn(electron, [root, `--remote-debugging-port=${debugPort}`, '--mute-audio', '--use-mock-keychain'], { env, stdio: 'ignore' });
        const { send: sendForever } = await connect(debugPort);
        const send = (method, params) => Promise.race([sendForever(method, params), sleep(8000).then(() => Promise.reject(new Error(`${method} takes too long: ${params?.expression ?? ''}`)))]);
        side.send = send;
        side.run = async (code) => {
            const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true });
            if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'Error on the page');
            return result.value;
        };
        await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
        await side.until(`typeof workspace === 'object' && !!document.querySelector('.topbar')`);
        await side.run(`localStorage.setItem('settings-section', 'devices'); localStorage.setItem('overview-day', new Date().toLocaleDateString('sv')); document.querySelector('.veil [aria-label="Close"]')?.click()`);
        await side.run(`document.querySelector('[data-icon="settings"]').click()`);
        await side.until(`!!document.querySelector('.settings-page .lead')`);
    };
    side.until = async (code, takes = 12_000) => {
        for (const end = Date.now() + takes; Date.now() < end; await sleep(100)) if (await side.run(code).catch(() => false)) return true;
        return false;
    };
    side.state = () => side.run(`workspace.request('devicesState')`);
    side.click = (selector) => side.run(`document.querySelector(${JSON.stringify(`.settings-page ${selector}`)}).click()`);
    side.picture = async (what) => pictures && writeFileSync(join(pictures, `${name}-${what}.png`), Buffer.from((await side.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    side.kill = (signal) => {
        const ended = new Promise((done) => side.app.once('exit', done));
        side.app.kill(signal);
        return Promise.race([ended, sleep(15_000).then(() => side.app.kill('SIGKILL'))]);
    };
    await side.open();
    return side;
}

export const isConnected = `workspace.request('devicesState').then((state) => state.devices[0]?.state === 'connected')`;
export const portOf = (side) => JSON.parse(readFileSync(join(side.home, 'data/devices/devices.json'), 'utf8')).port;

/** Without WebGL xterm writes real text into the page, and that can be read. */
export const readable = (side) => side.run(`(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...rest); }; })()`);

/** Turns both on and pairs them, without the clicks that `check-devices.mjs` looks at. */
export async function pairBoth(one, two) {
    for (const side of [one, two]) {
        await side.run(`workspace.request('switchDevices', true)`);
        await side.run(`workspace.request('renameDevice', '${side.name}')`);
    }
    await one.run(`workspace.request('openPairing')`);
    await two.run(`workspace.request('pairDevice', '127.0.0.1:${portOf(one)}')`);
    const code = `workspace.request('devicesState').then((state) => state.pairing?.code)`;
    await Promise.all([one, two].map((side) => side.until(code)));
    for (const side of [one, two]) await side.run(`workspace.request('confirmPairing', '${await side.run(code)}')`);
}

/** Runs the work, ends everything it has started and says how it went. */
export async function runChecks(most, work) {
    // Whatever hangs, nothing of it stays behind.
    setTimeout(() => {
        console.log('FAILED takes too long');
        for (const side of sides) side.app.kill('SIGKILL');
        process.exit(1);
    }, most).unref();
    try {
        await work();
    } catch (error) {
        failed++;
        console.log(`FAILED ${error.stack}`);
    } finally {
        await Promise.all(sides.map((side) => side.kill('SIGTERM')));
        for (const { home } of sides) rmSync(home, { recursive: true, force: true });
    }
    console.log(failed === 0 ? 'all fine' : `${failed} failed`);
    process.exit(failed === 0 ? 0 : 1);
}
