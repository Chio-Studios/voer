/*
 * Checks the preview tools in the real app: `pnpm build`, then `node scripts/check-preview.mjs [folder for pictures]`.
 * Runs invisibly with made-up data in a throwaway folder, the installed app is not touched.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { buildDemo } from './demo-data.mjs';

const PORT = 9418;
const root = resolve(import.meta.dirname, '..');
const pictures = process.argv[2];
const home = realpathSync(mkdtempSync(join(tmpdir(), 'workspace-check-')));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const PAGE = (name) => `<!doctype html><title>${name}</title><meta name="viewport" content="width=device-width"><style>
body{margin:0;font:16px system-ui;height:3000px}header{position:sticky;top:0;height:50px;background:#eee}.box{height:120px;overflow:auto;border:1px solid}.tall{height:600px}
#tip{display:none}#hover:hover+#tip{display:block}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}</style>
<header>Kopf ${name}</header><h1>Shop Start</h1><button id=save><span>Spei&shy;chern</span></button> <button disabled>Gesperrt</button> <button id=hover>Hilfe</button><p id=tip>Tooltip da</p>
<label>Name <input id=name value=alt></label><input type=password aria-label=Passwort value=geheim123><select aria-label=Farbe><option>Rot<option>Blau</select><input type=date aria-label=Datum>
<div class=box><div class=tall></div><button id=deep>Ganz innen</button></div><div style="position:relative;width:120px"><button id=under>Verdeckt</button><div id=lid style="position:absolute;inset:0;background:#fffa"></div></div>
<div style="display:contents;overflow-y:auto"><button id=sheet>Im Sheet</button></div><button id=ask>Löschen</button><button id=modal>Dialog</button><dialog id=d><p>Im Dialog</p><button id=inner>Fertig</button></dialog>
<p><a href="#" id=spa>Unterseite</a> <a id=port>Anderer Port</a> <a href="https://example.invalid/">Fremd</a></p><p style="margin-top:1500px" id=low>Weit unten</p><ol id=log></ol>
<script>const say=(t)=>{log.append(Object.assign(document.createElement('li'),{textContent:t}))};console.error('Testfehler');port.href='//localhost:'+(location.port==47821?47822:47821)+'/zwei';
save.onclick=(e)=>say('gespeichert '+e.isTrusted);ask.onclick=()=>say(confirm('Wirklich?')?'ja':'nein');modal.onclick=()=>d.showModal();inner.onclick=()=>d.close();spa.onclick=(e)=>{e.preventDefault();history.pushState({},'','/unter')};
document.getElementById('name').onkeydown=(e)=>e.key==='Enter'&&say('Enter '+e.target.value);document.querySelector('select').onchange=(e)=>say('Farbe '+e.target.value);
setTimeout(()=>{const late=document.createElement('button');late.textContent='Spät geladen';document.body.append(late)},1200)</script>`;

const servers = [47821, 47822].map((port) => createServer((request, response) => response.setHeader('content-type', 'text/html; charset=utf-8').end(PAGE(port === 47821 ? 'Eins' : 'Zwei'))).listen(port));

async function connect() {
    for (let round = 0; round < 60; round++, await sleep(250)) {
        const pages = await fetch(`http://127.0.0.1:${PORT}/json`).then((answer) => answer.json(), () => []);
        const page = pages.find((entry) => entry.type === 'page' && entry.url.includes('index.html'));
        if (!page) continue;
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((done) => (socket.onopen = done));
        const waiting = new Map();
        socket.onmessage = ({ data }) => {
            const message = JSON.parse(data);
            waiting.get(message.id)?.(message.result ?? message);
        };
        return (method, params = {}) => new Promise((done) => {
            const id = waiting.size + 1;
            waiting.set(id, done);
            socket.send(JSON.stringify({ id, method, params }));
        });
    }
    throw new Error('The app does not answer.');
}

const children = [];
/** A dev server running from a project folder, the way the app finds real ones. */
const serve = (folder, port, title) => children.push(spawn(process.execPath, ['-e', `require('http').createServer((q,r)=>r.setHeader('content-type','text/html').end('<title>${title}</title><h1>${title}</h1>')).listen(${port})`], { cwd: folder, stdio: 'ignore' }));

let failed = 0;
function check(what, isGood, answer = '') {
    if (!isGood) failed++;
    console.log(`${isGood ? 'ok    ' : 'FAILED'} ${what}${isGood ? '' : `\n       ${String(answer).slice(0, 700)}`}`);
}

const data = join(home, 'data');
const env = { HOME: home, VOER_DATA: data, VOER_HIDDEN: '1', PATH: `${join(home, 'bin')}:/usr/bin:/bin:/usr/sbin:/sbin`, SHELL: '/bin/zsh', LANG: 'de_DE.UTF-8', TMPDIR: process.env.TMPDIR ?? '/tmp', USER: 'kim' };
let app;
try {
    const { open } = buildDemo(home, { language: 'de' });
    const folderOf = (name) => join(home, 'Developer/projects/studio', name, 'main');
    const [first, second, third] = open;
    const resumeFile = join(data, 'resume.json');
    writeFileSync(resumeFile, JSON.stringify({ at: Date.now(), terminals: [first, second] }));
    serve(folderOf('coffee-shop'), 47831, 'Shop');
    serve(folderOf('delivery-app'), 47832, 'Lieferung');
    app = spawn(electron, [root, `--remote-debugging-port=${PORT}`, '--mute-audio', '--use-mock-keychain'], { env, stdio: 'ignore' });
    const send = await connect();
    const run = async (code) => {
        const { result, exceptionDetails, error } = await send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true });
        if (error) throw new Error(error.message);
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'Error on the page');
        return result.value;
    };
    const until = async (code) => {
        for (let round = 0; round < 40; round++, await sleep(150)) if (await run(code).catch(() => false)) return true;
        return false;
    };
    await send('Emulation.setDeviceMetricsOverride', { width: 2600, height: 1200, deviceScaleFactor: 1, mobile: false });
    await until(`typeof workspace === 'object' && document.querySelector('.topbar')`);
    await run(`localStorage.setItem('overview-day', new Date().toLocaleDateString('sv'))`);
    await run(`workspace.request('saveSettings', { panels: { steps: false, diff: true, preview: true } })`);
    const isRunning = (id) => `workspace.request('snapshot').then(({ terminals }) => terminals.find((entry) => entry.id === '${id}').running)`;
    check('After an update exactly the remembered sessions carry on', (await until(isRunning(first))) && (await until(isRunning(second))) && !(await run(isRunning(third))) && !existsSync(resumeFile));
    for (const id of [first, second]) await run(`workspace.request('startTerminal', '${id}', 150, 45)`);
    await until(`!document.querySelector('.veil') || (document.querySelector('.veil [aria-label="Schließen"]')?.click(), false)`);

    const client = (id) => async (name, input = {}) => {
        const { url, headers } = JSON.parse(readFileSync(join(data, `mcp/${id}.json`), 'utf8')).mcpServers.voer;
        const { result } = await (await fetch(url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) })).json();
        return { text: result.content.find((entry) => entry.type === 'text')?.text ?? '', image: result.content.find((entry) => entry.type === 'image'), isError: result.isError === true };
    };
    const [one, two] = [client(first), client(second)];
    const keep = (name, { image }) => pictures && image && writeFileSync(join(pictures, `${name}.${image.mimeType.endsWith('png') ? 'png' : 'jpg'}`), Buffer.from(image.data, 'base64'));
    const tab = async (words) => {
        await run(`[...document.querySelectorAll('.topbar button')].find((entry) => entry.title.includes('⌘K')).click()`);
        await until(`[...document.querySelectorAll('[role="option"]')].some((entry) => entry.textContent.includes(${JSON.stringify(words)}))`);
        await run(`[...document.querySelectorAll('[role="option"]')].find((entry) => entry.textContent.includes(${JSON.stringify(words)})).click()`);
    };
    let answer;

    await tab('Cart');
    await sleep(600);
    await one('show_preview', { url: 'http://localhost:47821/shop', title: 'Shop' });
    answer = await one('mark_preview', { marks: [{ text: 'Shop Start', label: 'Überschrift prüfen' }, { text: 'Speichern', label: 'Neuer Button' }, { text: 'Spät geladen', label: 'Kommt später' }, { selector: '#fehlt', label: 'Gibt es nicht' }] });
    check('marks three spots right after showing, reports the fourth', /3 of 4/.test(answer.text) && /4\. Gibt es nicht: NOT/.test(answer.text), answer.text);
    answer = await one('capture_preview');
    keep('markiert', answer);
    check('Picture comes back', answer.image?.data.length > 5000, answer.text);
    check('The bar names the marks', await until(`document.querySelector('.preview-use')?.textContent.includes('3 Markierungen')`));
    if (pictures) writeFileSync(join(pictures, 'app.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

    await run(`document.querySelector('.layer:not([hidden]) .xterm-helper-textarea').focus()`);
    answer = await one('click_preview', { text: 'Speichern' });
    check('Click', !answer.isError, answer.text);
    check('The keyboard stays in the terminal', await until(`document.activeElement.className.includes('xterm')`), await run(`document.activeElement.outerHTML.slice(0, 200)`));
    answer = await one('type_preview', { text: 'Name', value: 'Käthe & Söhne', key: 'Enter' });
    check('Typing replaces the content', /it now contains “Käthe & Söhne”/.test(answer.text), answer.text);
    check('The keyboard is still in the terminal afterwards', await until(`document.activeElement.className.includes('xterm')`));
    check('Nothing of it arrived in the terminal', !(await run(`workspace.request('consoleOutput', 'terminal', '${first}')`)).includes('Käthe'));
    await one('type_preview', { text: 'Farbe', value: 'Blau' });
    answer = await one('type_preview', { text: 'Datum', value: '2026-12-24' });
    check('Date set', !answer.isError, answer.text);
    answer = await one('click_preview', { text: 'Farbe' });
    check('A select does not open a macOS window', answer.isError && /type_preview/.test(answer.text), answer.text);
    answer = await one('click_preview', { selector: '#under' });
    check('A covered button is reported', answer.isError && /covered by <div>#lid/.test(answer.text), answer.text);
    answer = await one('click_preview', { text: 'Gesperrt' });
    check('A disabled button is reported', answer.isError && /disabled/.test(answer.text), answer.text);
    answer = await one('click_preview', { selector: '#deep' });
    check('Click in a scrolling area', !answer.isError, answer.text);
    answer = await one('click_preview', { text: 'Im Sheet' });
    const inSheet = await one('hover_preview', { text: 'Im Sheet' });
    check('A scrolling ancestor without an area of its own (display: contents) cuts nothing off', !answer.isError && !inSheet.isError, `${answer.text}\n${inSheet.text}`);
    answer = await one('click_preview', { text: 'Löschen' });
    check('A question is cancelled and named', /Wirklich\?”, cancelled/.test(answer.text), answer.text);
    answer = await one('click_preview', { text: 'Löschen', accept: true });
    check('A question is confirmed on request', /confirmed/.test(answer.text), answer.text);
    answer = await one('read_preview');
    check('Page read: everything arrived', ['gespeichert true', 'Enter Käthe & Söhne', 'Farbe Blau', 'nein', 'ja', '“2026-12-24”', 'Gesperrt (disabled)'].every((part) => answer.text.includes(part)), answer.text);
    check('The password is not in the answer', !answer.text.includes('geheim123'));
    answer = await one('click_preview', { selector: 'button[' });
    check('Invalid selector', answer.isError && /invalid/.test(answer.text), answer.text);

    await one('click_preview', { text: 'Dialog' });
    answer = await one('mark_preview', { marks: [{ text: 'Fertig', label: 'Im Dialog' }] });
    answer = await one('capture_preview');
    keep('dialog', answer);
    answer = await one('click_preview', { text: 'Fertig' });
    check('Dialog used', !answer.isError, answer.text);
    await one('click_preview', { text: 'Dialog' });
    await one('type_preview', { key: 'Escape' });
    answer = await one('read_preview');
    check('Escape closes the dialog', !answer.text.includes('Im Dialog'), answer.text);
    const hover = await one('hover_preview', { text: 'Hilfe' });
    answer = await one('read_preview');
    check('Hover shows the tooltip', answer.text.includes('Tooltip da'), `${hover.text}\n${answer.text}`);
    answer = await one('scroll_preview', { direction: 'down' });
    check('Scrolling', /pixels [1-9]/.test(answer.text), answer.text);
    await one('scroll_preview', { direction: 'top' });
    answer = await one('resize_preview', { width: 'phone' });
    check('Phone is 390 wide', /390 pixels/.test(answer.text), answer.text);
    await one('resize_preview', { width: 'full' });
    await one('scheme_preview', { scheme: 'dark' });
    answer = await one('capture_preview', { selector: 'h1' });
    keep('dunkel', answer);
    check('Crop', !answer.isError && /<h1>/.test(answer.text), answer.text);
    answer = await one('read_console', { filter: '[error]' });
    check('Console', /Testfehler/.test(answer.text), answer.text);

    const chips = (title) => run(`[...document.querySelectorAll('.layer:not([hidden]) .repos button')].map((entry) => entry.textContent).join('|')`).then((shown) => shown.includes(title));
    check('Only the service of the own project is in the preview', (await until(`[...document.querySelectorAll('.layer:not([hidden]) .repos button')].some((entry) => entry.textContent.includes(':47831'))`)) && !(await chips(':47832')));
    await run(`document.querySelector('.layer:not([hidden]) .show-all').click()`);
    check('“Show all” adds the foreign one', await chips(':47832'));
    await run(`document.querySelector('.layer:not([hidden]) .show-all').click()`);
    check('and takes it away again', !(await chips(':47832')));
    answer = await one('list_open');
    check('list_open separates own and foreign services', /of your projects:\n- http:\/\/localhost:47831/.test(answer.text) && /Ports of other projects[^\n]*\n- delivery-app[^\n]*47832/.test(answer.text) && !answer.text.includes('localhost:47832'), answer.text);
    await tab('Home page');
    check('Without a service of its own the preview stays empty', await until(`!!document.querySelector('.layer:not([hidden]) .preview .empty')`) && !(await run(`!!document.querySelector('.layer:not([hidden]) webview')`)));
    await tab('Push for');
    check('Every session opens its own service', await until(`document.querySelector('.layer:not([hidden]) webview')?.getURL().includes('47832')`));
    await tab('Cart');
    check('When switching back the own page is still there', await until(`document.querySelector('.layer:not([hidden]) webview')?.getURL().includes('47821')`));

    const inPage = (id, code) => run(`(async () => { const view = [...document.querySelectorAll('webview')].find((entry) => entry.getURL().includes(${JSON.stringify(id)})); return view.executeJavaScript(${JSON.stringify(code)}); })()`);
    const RIGHTS = `(async () => [Notification.permission, ...await Promise.all(['geolocation', 'camera', 'microphone', 'clipboard-read'].map((name) => navigator.permissions.query({ name }).then(({ state }) => state)))].filter((state) => state === 'granted').length)()`;
    const areaOf = (id) => run(`[...document.querySelectorAll('webview')].find((entry) => entry.getURL().includes(${JSON.stringify(id)}))?.partition`);
    await two('show_preview', { url: 'http://localhost:47822/bereich', title: 'Bereich' });
    answer = await two('read_preview');
    check('A session never opened shows the page from Claude, not its own service', /localhost:47822\/bereich/.test(answer.text), answer.text);
    await inPage(':47821', `document.cookie = 'wer=eins; max-age=9999'`);
    const [areaOne, areaTwo] = [await areaOf(':47821'), await areaOf(':47822')];
    check('Two projects have separate sign-ins', areaOne !== areaTwo && (await inPage(':47821', 'document.cookie')).includes('wer=eins') && !(await inPage(':47822', 'document.cookie')).includes('wer=eins'), `${areaOne} ${areaTwo}`);
    check('Pages get notifications, camera, microphone or location in no area', (await inPage(':47821', RIGHTS)) === 0 && (await inPage(':47822', RIGHTS)) === 0);
    const isLoaded = (partition, src) => run(`new Promise((done) => { const view = document.createElement('webview'); view.partition = ${JSON.stringify(partition)}; view.src = ${JSON.stringify(src)}; const end = (isThere) => { view.remove(); done(isThere); }; view.addEventListener('dom-ready', () => end(true)); setTimeout(() => end(false), 1500); document.body.append(view); })`);
    check('The app does not load foreign areas and files, its own it does', !(await isLoaded('persist:fremd', 'http://localhost:47821/x')) && !(await isLoaded(areaTwo, 'file:///etc/hosts')) && (await isLoaded(areaTwo, 'http://localhost:47821/x')));
    await run(`workspace.request('saveSettings', { separateLogins: false })`);
    await until(`[...document.querySelectorAll('webview')].length > 0 && [...document.querySelectorAll('webview')].every((entry) => entry.partition === 'persist:preview')`);
    answer = await one('read_preview');
    check('Switched off, all share the old area, the tools keep working', !answer.isError && (await areaOf(':47821')) === 'persist:preview' && !(await inPage(':47821', 'document.cookie')).includes('wer=eins'), answer.text);
    await run(`workspace.request('saveSettings', { separateLogins: true })`);
    await until(`[...document.querySelectorAll('webview')].some((entry) => entry.partition === ${JSON.stringify(areaOne)})`);
    answer = await one('read_preview');
    check('Switched on again, the sign-in of the project is still there', !answer.isError && (await inPage(':47821', 'document.cookie')).includes('wer=eins'), answer.text);
    const hide = (panels) => run(`workspace.request('saveSettings', { panels: ${JSON.stringify(panels)} })`);
    const isSeen = `document.querySelector('.layer:not([hidden]) .preview')?.checkVisibility() === true`;
    for (const [size, width] of [['breit', 2600], ['schmal', 1500]]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 1200, deviceScaleFactor: 1, mobile: false });
        for (const diff of [true, false]) {
            await hide({ steps: false, diff, preview: false });
            await until(`!document.querySelector('.layer:not([hidden]) .preview')`);
            answer = await one('show_preview', { url: 'http://localhost:47821/shop', title: 'Shop' });
            check(`A hidden preview opens when something is shown (${size}, diff ${diff ? 'on' : 'off'})`, /is now in/.test(answer.text) && (await until(isSeen)), answer.text);
        }
    }
    await hide({ steps: false, diff: true, preview: false });
    answer = await two('show_preview', { url: 'http://localhost:47822/zwei', title: 'Zwei' });
    check('If the person looks at another session, it stays closed and the answer says so', /NOT visible/.test(answer.text) && !(await run(isSeen)), answer.text);
    await send('Emulation.setDeviceMetricsOverride', { width: 2600, height: 1200, deviceScaleFactor: 1, mobile: false });
    await hide({ steps: false, diff: true, preview: true });
    await until(isSeen);

    const variants = ['hell', 'dunkel'].map((name) => join(home, `${name}.png`));
    for (const path of variants) writeFileSync(path, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    writeFileSync(join(home, 'falsch.png'), '<html><script>document.title="nein"</script>');
    answer = await one('show_images', { title: 'Farben', images: [{ path: join(home, 'falsch.png'), title: 'Falsch' }] });
    check('HTML with the name of an image is not shown', answer.isError && /not an image/.test(answer.text), answer.text);
    answer = await one('show_images', { title: 'Farben', images: variants.map((path, index) => ({ path, title: ['Hell', 'Dunkel'][index] })), choose: true });
    check('Two variants are in the preview', !answer.isError && (await until(`[...document.querySelectorAll('.layer:not([hidden]) .shown-image img')].filter((image) => image.naturalWidth > 0).length === 2`)), answer.text);
    if (pictures) writeFileSync(join(pictures, 'auswahl.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await run(`document.querySelectorAll('.layer:not([hidden]) .shown-image')[1].click()`);
    check('A click on an image enlarges it and writes nothing', (await until(`document.querySelector('.gallery img')?.alt === 'Dunkel'`)) && !(await run(`workspace.request('consoleOutput', 'terminal', '${first}')`)).includes('Variante'));
    await run(`document.querySelector('.gallery').click()`);
    await run(`document.querySelectorAll('.layer:not([hidden]) .image-choice li > div button')[1].click()`);
    check('The button writes the choice into the input and does not send it', (await until(`document.querySelectorAll('.layer:not([hidden]) .image-choice li')[1].dataset.chosen === 'true'`)) && (await until(`workspace.request('consoleOutput', 'terminal', '${first}').then((text) => text.includes('Variante 2, „Dunkel“'))`)) && !(await run(`workspace.request('consoleOutput', 'terminal', '${first}')`)).includes('[Enter]'));
    await run(`document.querySelector('.layer:not([hidden]) .shown-pages [aria-label="Farben entfernen"]').click()`);
    check('Without the images the page from before is back', await until(`!document.querySelector('.layer:not([hidden]) .shown-image') && document.querySelector('.layer:not([hidden]) .page')?.hidden === false && document.querySelector('.layer:not([hidden]) webview')?.getURL().includes('47821')`));

    await two('show_preview', { url: 'http://localhost:47822/zwei', title: 'Zwei' });
    const both = await Promise.all([one('read_preview', { selector: 'header' }), two('read_preview', { selector: 'header' })]);
    check('Two sessions, each with its preview, also tabs never opened', both[0].text.includes('Kopf Eins') && both[1].text.includes('Kopf Zwei'), both.map(({ text }) => text).join('\n'));
    await two('mark_preview', { marks: [{ text: 'Shop Start', label: 'Hintergrund' }] });
    answer = await two('capture_preview');
    keep('hintergrund', answer);
    check('Picture from a tab in the background', answer.image?.data.length > 5000, answer.text);
    await tab('Push for');
    await sleep(500);
    answer = await one('click_preview', { text: 'Speichern' });
    check('Click while another tab is in front', !answer.isError, answer.text);

    await one('mark_preview', { marks: [{ text: 'Speichern', label: 'weg nach Wechsel' }] });
    answer = await one('click_preview', { text: 'Unterseite' });
    check('Change within the page', /Page: http:\/\/localhost:47821\/unter/.test(answer.text), answer.text);
    check('Mark gone afterwards', (await run(`workspace.request('snapshot').then(({ previews }) => previews.find((entry) => entry.terminalId === '${first}').marks)`)) === 0);
    answer = await one('click_preview', { text: 'Anderer Port' });
    check('Claude follows its own click to another port', /localhost:47822\/zwei/.test(answer.text) && !(await one('read_preview')).isError, answer.text);
    await run(`(() => { const view = [...document.querySelectorAll('webview')].find((entry) => entry.getURL().includes('47822') && entry.closest('.layer').hidden); return view.loadURL('http://localhost:47821/mensch').catch(() => 0); })()`);
    answer = await one('click_preview', { text: 'Speichern' });
    check('If the person has changed the page, nothing is clicked', answer.isError && /no longer http:\/\/localhost:47822/.test(answer.text), answer.text);
    await one('show_preview', { url: 'http://localhost:47821/shop', title: 'Shop' });
    answer = await one('click_preview', { text: 'Fremd' });
    answer = await one('read_preview');
    check('A foreign address is not read', answer.isError, answer.text);
    await one('show_preview', { url: 'http://localhost:47899/', title: 'Tot' });
    answer = await one('read_preview');
    check('Service does not answer', answer.isError && /not responding/.test(answer.text), answer.text);

    const master = await run(`workspace.request('openMaster').then(({ id }) => id)`);
    await run(`document.querySelector('.master-button').click()`);
    await until(`document.querySelector('.master .xterm')`);
    await sleep(1200);
    const boss = client(master);
    answer = await boss('show_images', { title: 'Entwurf', images: variants.map((path, index) => ({ path, title: ['Eins', 'Zwei'][index] })), choose: true });
    check('The master shows images beside it', !answer.isError && (await until(`[...document.querySelectorAll('.master-preview .shown-image img')].filter((image) => image.naturalWidth > 0).length === 2`)), answer.text);
    check('Its preview fills the space beside it up to the gap', await run(`(() => { const { left, right } = document.querySelector('.master-preview').getBoundingClientRect(); return Math.abs(innerWidth - right - 10) < 3 && Math.abs(left - document.querySelector('.master').getBoundingClientRect().right - 10) < 3; })()`));
    if (pictures) writeFileSync(join(pictures, 'master.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await run(`document.querySelectorAll('.master-preview .image-choice li > div button')[0].click()`);
    check('The choice is in the input of the master', await until(`workspace.request('consoleOutput', 'terminal', '${master}').then((text) => text.includes('Variante 1, „Eins“'))`));
    await run(`document.querySelector('.master-preview [aria-label="Vorschau schließen"]').click()`);
    check('Closed it stays closed', await until(`!document.querySelector('.master-preview')`));
    await boss('show_preview', { url: 'http://localhost:47821/shop', title: 'Shop' });
    check('The master has an area of its own', await until(`document.querySelector('.master-preview webview')?.partition === 'persist:preview-no-project'`));
    check('If the master shows a page, it opens again', await until(`document.querySelector('.master-preview webview')?.getURL().includes('47821')`));
} finally {
    if (app && app.exitCode === null) {
        const ended = new Promise((done) => app.once('exit', done));
        app.kill('SIGTERM');
        await Promise.race([ended, sleep(8000).then(() => app.kill('SIGKILL'))]);
    }
    for (const server of servers) server.close();
    for (const child of children) child.kill();
    rmSync(home, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : 'all fine');
process.exit(failed ? 1 : 0);
