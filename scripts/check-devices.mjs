/*
 * Checks the connection between two real apps on this computer: `pnpm build`, then `node scripts/check-devices.mjs [folder for pictures]`.
 * Runs invisibly with made-up data in throwaway folders, the installed app is not touched.
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';
import { connect, root, sleep } from './demo-app.mjs';
import { buildDemo } from './demo-data.mjs';

const pictures = process.argv[2];
let failed = 0;
function check(what, isGood, answer = '') {
    if (!isGood) failed++;
    console.log(`${isGood ? 'ok    ' : 'FAILED'} ${what}${isGood ? '' : `\n       ${JSON.stringify(answer).slice(0, 500)}`}`);
}

async function start(name, debugPort, language) {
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

const listening = (side) => {
    try {
        return execFileSync('/usr/sbin/lsof', ['-nP', '-a', '-p', String(side.app.pid), '-iTCP', '-sTCP:LISTEN'], { encoding: 'utf8' }).split('\n').filter((line) => line.includes('LISTEN') && !line.includes('127.0.0.1'));
    } catch {
        return [];
    }
};
const isConnected = `workspace.request('devicesState').then((state) => state.devices[0]?.state === 'connected')`;
const isAway = `workspace.request('devicesState').then((state) => state.devices[0]?.state === 'away')`;
const portOf = (side) => JSON.parse(readFileSync(join(side.home, 'data/devices/devices.json'), 'utf8')).port;

const sides = [];
// Whatever hangs, nothing of it stays behind.
setTimeout(() => {
    console.log('FAILED takes too long');
    for (const side of sides) side.app.kill('SIGKILL');
    process.exit(1);
}, 85_000).unref();
try {
    await Promise.all([start('Studio', 9431, 'de'), start('Desk', 9432, 'en')]);
    sides.sort((a, b) => b.name.localeCompare(a.name));
    const [one, two] = sides;
    check('off: no port is open to the network', listening(one).length + listening(two).length === 0, listening(one));
    for (const side of sides) {
        await side.click('[role="switch"]');
        await side.until(`!!document.querySelector('.settings-page .pairing')`);
        await side.run(`workspace.request('renameDevice', '${side.name}')`);
    }
    check('on: exactly one port each', listening(one).length === 1 && listening(two).length === 1, [listening(one), listening(two)]);
    await one.picture('1-on');
    await one.click('.pairing button');
    await one.until(`!!document.querySelector('.settings-page output')`);
    await one.picture('2-open');
    await two.run(`workspace.request('pairDevice', '127.0.0.1:${portOf(one)}')`);
    const code = `document.querySelector('.settings-page output[data-code]')?.textContent ?? ''`;
    await Promise.all(sides.map((side) => side.until(`${code} !== ''`)));
    const codes = await Promise.all(sides.map((side) => side.run(code)));
    check('both show the same code', codes[0] === codes[1] && /^\d{3} \d{3}$/.test(codes[0]), codes);
    await Promise.all(sides.map((side) => side.picture('3-code')));
    await one.click('.pairing .primary');
    await one.picture('4-waiting');
    check('one click alone does not pair', (await one.state()).devices.length === 0);
    await two.click('.pairing .primary');
    check('connected on both', (await one.until(isConnected)) && (await two.until(isConnected)), await one.state());

    for (const side of sides) {
        await side.click('.device-rows [data-icon="swap"]');
        await side.until(`/\\d ms/.test(document.querySelector('.device-rows [role="status"]')?.textContent ?? '')`);
        const said = await side.run(`document.querySelector('.device-rows [role="status"]').textContent`);
        check(`“Test connection” from ${side.name}: ${said}`, /\d ms.*\d ms/.test(said), said);
    }
    await Promise.all(sides.map((side) => side.picture('5-connected')));

    const cards = (side) => side.run(`[...document.querySelectorAll('.card.remote')].map((card) => ({ name: card.querySelector('.body .device-sign').textContent, state: card.querySelector('.eyebrow').textContent, title: card.querySelector('.title').textContent, isAway: card.classList.contains('away') }))`);
    const remotes = `document.querySelectorAll('.card.remote').length > 0`;
    await Promise.all(sides.map((side) => side.until(remotes)));
    check('sessions of the other one are on the map with its name', (await cards(one)).every(({ name }) => name === 'Desk') && (await cards(two)).every(({ name }) => name === 'Studio') && (await cards(one)).length > 0, await cards(one));
    await one.run(`document.querySelector('.settings [aria-label]:is(.panel-icon)').click()`);
    await sleep(600);
    await one.picture('5b-map');
    const session = await one.run(`(() => { const card = document.querySelector('.card.remote'); const { x, y, width, height } = card.getBoundingClientRect(); return { id: card.dataset.id.split('/')[1], x: x + width / 2, y: y + height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await one.send('Input.dispatchMouseEvent', { type, x: session.x, y: session.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    await one.until(`!!document.querySelector('.remote-view')`);
    if (!(await one.until(`document.querySelectorAll('.remote-view article').length > 0`, 4000))) check('the conversation comes over', false, await one.run(`document.querySelector('.remote-view')?.textContent ?? 'no view'`));
    await sleep(900);
    await one.picture('5c-reading');
    const line = JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), cwd: two.home, uuid: 'live-1', message: { role: 'assistant', id: 'live-1', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Written just now on the other device.' }], usage: { output_tokens: 1 } } });
    const since = Date.now();
    appendFileSync(join(two.home, `.claude/projects/-demo/${session.id}.jsonl`), `${line}\n`);
    const isLive = await one.until(`document.querySelector('.remote-view .chat')?.textContent.includes('Written just now')`, 9000);
    check(`reading along live, ${((Date.now() - since) / 1000).toFixed(1)} s behind`, isLive);

    const strip = `document.querySelector('.remote-view .strip')?.textContent ?? ''`;
    check('writing is off until the other device allows it', (await one.run(`!document.querySelector('.remote-write')`)) && /Aufträge annehmen/.test(await one.run(strip)), await one.run(strip));
    const direct = await one.run(`workspace.request('sendRemote', document.querySelector('.card.remote').dataset.id, 'Not allowed')`);
    check('and the other device refuses it itself', direct.refusal === 'forbidden', direct);
    await two.run(`document.querySelector('.device-rows .field [role="switch"]').click()`);
    await one.until(`!!document.querySelector('.remote-write')`);
    await one.picture('5d-writing');
    const said = await one.run(`workspace.request('sendRemote', '${await one.run(`document.querySelector('.card.remote').dataset.id`)}', '!echo from the other device')`);
    const window = await two.run(`workspace.request('snapshot').then((data) => data.terminals.find((terminal) => terminal.sessionId === '${session.id}').id)`);
    const typed = `workspace.request('consoleOutput', 'terminal', '${window}')`;
    const isThere = await two.until(`${typed}.then((text) => text.includes('From “Studio”: !echo from the other device'))`, 15_000);
    check('once allowed, a task starts the paused session and is a message, not a command', !said.refusal && isThere, [said, await two.run(typed)]);
    const facts = (await one.state()).devices[0].facts;
    const project = facts.projects.find(({ name }) => name === 'weather-station');
    const begun = await one.run(`workspace.request('startRemote', '${(await one.state()).devices[0].id}', ${JSON.stringify(project.path)}, 'Look around')`);
    check('a new session starts in a project over there', !begun.refusal && (await two.until(`workspace.request('snapshot').then((data) => data.terminals.some((terminal) => terminal.sessionId === '${begun.session}' && terminal.running))`)), begun);
    const orders = await two.run(`workspace.request('snapshot').then((data) => data.orders.map(({ kind, refusal }) => kind + (refusal ?? '')))`);
    check('everything that came is listed there, also what was refused', JSON.stringify(orders) === JSON.stringify(['start', 'send', 'sendforbidden']), orders);
    check('both tasks have gone in and no longer wait', await two.until(`workspace.request('snapshot').then((data) => data.orders.every(({ state }) => state === undefined))`, 9000), await two.run(`workspace.request('snapshot').then((data) => data.orders.map(({ kind, state }) => [kind, state]))`));
    await two.until(`document.querySelectorAll('.order-rows li').length === 3`, 3000);
    await two.run(`document.querySelector('.order-rows').scrollIntoView({ block: 'end' })`);
    await two.picture('5e-orders');

    // The one that was called crashes, then the one that has called.
    for (const [gone, other] of [[one, two], [two, one]]) {
        await gone.kill('SIGKILL');
        check(`${gone.name} crashed: ${other.name} notices`, await other.until(isAway, 30_000), await other.state());
        await other.until(`document.querySelectorAll('.card.remote').length === document.querySelectorAll('.card.away').length`, 3000);
        check('its sessions turn gray and stay', (await cards(other)).length > 0 && (await cards(other)).every(({ isAway }) => isAway), await cards(other));
        if (gone === one) await other.picture('6-away');
        else await other.picture('6b-reading-away');
        const since = Date.now();
        await gone.open();
        const isBack = (await gone.until(isConnected, 35_000)) && (await other.until(isConnected));
        check(`${gone.name} is back: connected again by itself, ${((Date.now() - since) / 1000).toFixed(1)} s after its start`, isBack, await gone.state());
    }
    await one.click('[role="switch"]');
    await one.until(`!document.querySelector('.settings-page .pairing')`);
    check('off again: port closed, device stays in the list', listening(one).length === 0 && (await one.state()).devices.length === 1 && (await two.until(isAway)), listening(one));
    await one.click('[role="switch"]');
    check('on again: connected', await one.until(isConnected, 35_000), await one.state());
    await one.run(`workspace.request('unpairDevice', (await workspace.request('devicesState')).devices[0].id)`.replace(/^/, '(async () => { await ').concat(' })()'));
    check('unpaired: the other one hears of it', await two.until(`workspace.request('devicesState').then((state) => state.devices[0]?.state === 'ended')`), await two.state());
    await two.picture('7-ended');
} catch (error) {
    failed++;
    console.log(`FAILED ${error.stack}`);
} finally {
    await Promise.all(sides.map((side) => side.kill('SIGTERM')));
    for (const { home } of sides) rmSync(home, { recursive: true, force: true });
}
console.log(failed === 0 ? 'all fine' : `${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
