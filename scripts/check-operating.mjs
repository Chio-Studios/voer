/*
 * Checks operating another computer between two real apps: `pnpm build`, then `node scripts/check-operating.mjs [folder for pictures]`.
 * Runs invisibly with made-up data in throwaway folders, the installed app is not touched.
 */
import { existsSync } from 'node:fs';
import { sleep } from './demo-app.mjs';
import { check, isConnected, portOf, runChecks, sides, start } from './two-apps.mjs';

/** Without WebGL xterm writes real text into the page, and that can be read. */
const readable = (side) => side.run(`(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...rest); }; })()`);

await runChecks(85_000, async () => {
    await Promise.all([start('Studio', 9433, 'de'), start('Desk', 9434, 'en')]);
    sides.sort((a, b) => b.name.localeCompare(a.name));
    const [here, there] = sides;
    await Promise.all(sides.map(readable));
    for (const side of sides) {
        await side.run(`workspace.request('switchDevices', true)`);
        await side.run(`workspace.request('renameDevice', '${side.name}')`);
    }
    await here.run(`workspace.request('openPairing')`);
    await there.run(`workspace.request('pairDevice', '127.0.0.1:${portOf(here)}')`);
    const code = `workspace.request('devicesState').then((state) => state.pairing?.code)`;
    await Promise.all(sides.map((side) => side.until(code)));
    for (const side of sides) await side.run(`workspace.request('confirmPairing', '${await side.run(code)}')`);
    check('connected', (await here.until(isConnected)) && (await there.until(isConnected)));

    const size = (side) => side.run(`(() => { const rows = document.querySelectorAll('.view .xterm-rows > div'); return { rows: rows.length, font: getComputedStyle(document.querySelector('.view .xterm-rows')).fontSize }; })()`);
    const card = `document.querySelector('.card.remote')`;
    await here.until(`!!${card}`);
    await here.run(`document.querySelector('.settings [aria-label]:is(.panel-icon)').click()`);
    await sleep(500);
    const { id, x, y } = await here.run(`(() => { const card = ${card}; const { x, y, width, height } = card.getBoundingClientRect(); return { id: card.dataset.id, x: x + width / 2, y: y + height / 2 }; })()`);
    const click = async (side, place) => {
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await side.send('Input.dispatchMouseEvent', { type, ...place, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    };
    await click(here, { x, y });
    await here.until(`!!document.querySelector('.remote-view article')`);
    check('off: only reading, and it says how to get the window', await here.run(`!document.querySelector('.xterm') && /ganz bedienen/.test(document.querySelector('.remote-view .strip').textContent)`));

    const toggle = `[...document.querySelectorAll('.device-rows [role="switch"]')].at(-1)`;
    await there.until(`!!${toggle}`);
    await there.run(`${toggle}.click()`);
    await there.run(`${toggle}.scrollIntoView({ block: 'center' })`);
    await sleep(300);
    await there.picture('1-switch');
    check('on: the window appears by itself', await here.until(`!!document.querySelector('.remote-window .xterm')`));
    const screen = `(document.querySelector('.remote-window .xterm-rows')?.innerText.replace(/\\u00a0/g, ' ') ?? '')`;
    check('with what is on its screen', await here.until(`${screen}.trim().length > 40`), await here.run(screen));
    if (process.env.VOER_LOOK) console.log(await size(here));
    await here.picture('2-window');
    const diff = `(document.querySelector('.remote-window .diff')?.innerText ?? '')`;
    check('the diff shows what this session has changed there', await here.until(`${diff}.includes('src/cart/Cart.tsx') && document.querySelectorAll('.remote-window .diff .line.add').length > 0`), await here.run(diff));
    check('and the context is below the window', await here.until(`!!document.querySelector('.remote-window .value-context')`));
    await here.picture('2b-diff');
    await here.run(`[...document.querySelectorAll('.remote-window .diff .choice button')].at(-1).click()`);
    check('its commits are listed', await here.until(`document.querySelectorAll('.remote-window .commits li').length > 0`), await here.run(diff));
    await here.picture('2c-commits');
    await here.run(`document.querySelector('.remote-window .commits li button').click()`);
    check('and one of them opens', await here.until(`document.querySelectorAll('.remote-window .diff .line').length > 0 && !document.querySelector('.remote-window .commits')`), await here.run(diff));
    await here.run(`[...document.querySelectorAll('.remote-window + *, .remote-window .statusbar button')].find((button) => /Ablauf/.test(button.textContent)).click()`);
    await here.until(`document.querySelectorAll('.remote-window .steps .step button').length > 0`);
    await here.run(`document.querySelector('.remote-window .steps .step button').click()`);
    check('a step shows what is in it', await here.until(`(document.querySelector('.remote-window .step-detail pre')?.textContent ?? '') !== ''`));
    await here.picture('2d-steps');
    await here.run(`document.querySelector('.remote-window .xterm-helper-textarea').focus()`);

    const session = id.split('/')[1];
    const windowThere = await there.run(`workspace.request('snapshot').then((data) => data.terminals.find((terminal) => terminal.sessionId === '${session}').id)`);
    const outputThere = (part = windowThere) => `workspace.request('consoleOutput', 'terminal', '${part}')`;
    const type = (text) => here.send('Input.insertText', { text });
    const press = async (key, keyCode) => {
        for (const kind of ['keyDown', 'keyUp']) await here.send('Input.dispatchKeyEvent', { type: kind, key, code: key, windowsVirtualKeyCode: keyCode, ...(kind === 'keyDown' && key === 'Enter' ? { text: '\r' } : {}) });
    };
    const since = Date.now();
    await type('typed from afar');
    check('typing arrives there', await there.until(`${outputThere()}.then((text) => text.includes('typed from afar'))`));
    check(`and is seen here, ${Date.now() - since} ms there and back`, await here.until(`${screen}.includes('typed from afar')`), await here.run(screen));

    check('over there the header says who operates', await there.until(`/Studio/.test(document.querySelector('.devices-hint[data-operated]')?.textContent ?? '')`));
    await there.run(`document.querySelector('.settings [aria-label]:is(.panel-icon)').click()`);
    await sleep(500);
    const own = await there.run(`(() => { const { x, y, width, height } = document.querySelector('.card[data-id*="${session}"], .card[data-id*="${windowThere}"]').getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
    await click(there, own);
    check('and so does the window itself', await there.until(`!!document.querySelector('.operated')`));
    const rowsThere = `document.querySelector('.view .xterm-rows').innerText.replace(/\\u00a0/g, ' ')`;
    await there.until(`${rowsThere}.includes('typed from afar')`);
    const sizes = [await size(here), await size(there)];
    check('both draw the same number of lines', sizes[0].rows === sizes[1].rows, sizes);
    await there.picture('3-operated');

    await here.run(`(() => { const data = new DataTransfer(); data.items.add(new File([new Uint8Array(300000)], 'photo one.png', { type: 'image/png' })); document.querySelector('.remote-window .xterm-host .xterm-helper-textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); })()`);
    const pathThere = `${outputThere()}.then((text) => /\\/\\S*from-devices\\S*photo\\\\ one\\.png/.exec(text.replace(/\\r?\\n/g, ''))?.[0] ?? '')`;
    await there.until(`${pathThere}.then((path) => path !== '')`);
    const path = (await there.run(pathThere)).replaceAll('\\', '');
    check('a pasted picture lies there, and its path is in the input', path !== '' && existsSync(path), [path, (await there.run(outputThere())).slice(-300), await here.run(`document.querySelector('.notice')?.innerText ?? ''`)]);
    await here.picture('4-picture');

    await here.run(`[...document.querySelectorAll('.remote-window .choice button')].at(1).click()`);
    const shell = `workspace.request('snapshot').then((data) => data.terminals.find((terminal) => terminal.belongsTo === '${windowThere}' && terminal.running)?.id ?? '')`;
    await there.until(`${shell}.then((id) => id !== '')`);
    await sleep(700);
    await type('echo $((40+2))');
    await press('Enter', 13);
    check('the plain terminal runs a command', await here.until(`/^42/m.test(${screen})`), await here.run(screen));
    await here.picture('5-shell');
    await here.run(`[...document.querySelectorAll('.remote-window .choice button')].at(0).click()`);
    await here.until(`${screen}.includes('typed from afar')`);

    await there.kill('SIGKILL');
    check('the other one crashed: the last state stays, in gray', (await here.until(`!!document.querySelector('.remote-window[data-away]')`, 30_000)) && /typed from afar/.test(await here.run(screen)), await here.run(screen));
    await here.run(`[...document.querySelectorAll('.remote-window .diff .choice button')].at(0).click()`);
    check('its diff can still be looked at', await here.until(`${diff}.includes('src/cart/Cart.tsx') && document.querySelectorAll('.remote-window .diff .line').length > 0`), await here.run(diff));
    await here.run(`[...document.querySelectorAll('.remote-window .diff .choice button')].at(2).click()`);
    check('what was never fetched says why it is missing', await here.until(`/nicht verbunden/.test(${diff})`), await here.run(diff));
    await here.run(`[...document.querySelectorAll('.remote-window .diff .choice button')].at(0).click()`);
    await here.until(`document.querySelectorAll('.remote-window .diff .line').length > 0`);
    await here.picture('6-away');
    await there.open();
    await readable(there);
    await here.until(isConnected, 30_000);
    check('back again: nothing starts by itself, there is a button for it', await here.until(`!document.querySelector('.remote-window[data-away]') && !!document.querySelector('.remote-window .strip .primary')`), await here.run(`document.querySelector('.view')?.innerText`));
    await here.picture('7-back');
    await here.run(`document.querySelector('.remote-window .strip .primary').click()`);
    check('and it goes on from here', (await here.until(`!document.querySelector('.remote-window .strip .primary') && ${screen}.trim().length > 40`)) && (await there.until(`document.querySelector('.devices-hint[data-operated]') !== null`)), [await here.run(`document.querySelector('.remote-window .strip')?.innerText ?? 'no strip'`), await there.run(`workspace.request('snapshot').then((data) => [data.operators, data.terminals.filter((terminal) => terminal.running).length])`)]);
    await there.picture('8-again');
    await here.picture('8-again');
    await there.run(`workspace.request('devicesState').then((state) => workspace.request('allowOperating', state.devices[0].id, false))`);
    check('turned off: closed at once, reading stays', await here.until(`!document.querySelector('.remote-window') && !!document.querySelector('.remote-view')`));
});
