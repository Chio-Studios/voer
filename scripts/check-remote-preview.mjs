/*
 * Checks the preview of a page on another device between two real apps: `pnpm build`, then `node scripts/check-remote-preview.mjs [folder for pictures]`.
 * Runs invisibly with made-up data in throwaway folders, the installed app is not touched.
 * Not covered: “Picture to Claude”, Electron takes no picture of a page in an invisible window.
 * Both apps are on one computer, so “the other device” is proven by what stays closed: a port that is open here but belongs to no session there.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { join } from 'node:path';
import { sleep } from './demo-app.mjs';
import { check, isConnected, pairBoth, readable, runChecks, sides, start } from './two-apps.mjs';

const [SHOP, STRANGER] = [48_731, 48_732];
/** A dev server that reloads its page through a web socket, like Vite and Next. */
const SERVER = `
const { createServer } = require('node:http');
const { createHash } = require('node:crypto');
const [port, name] = [Number(process.argv[2]), process.argv[3]];
let round = 1;
const sockets = new Set();
createServer((request, response) => {
    if (request.url === '/next') { round++; for (const socket of sockets) socket.write(Buffer.from([0x81, 2, 0x67, 0x6f])); return void response.end('ok'); }
    if (request.url === '/style.css') return void response.writeHead(200, { 'content-type': 'text/css' }).end('body{margin:0;font:18px system-ui;background:#faf6ef;color:#3b2a1a}main{padding:48px}h1{font-size:40px}');
    response.writeHead(200, { 'content-type': 'text/html' }).end('<title>' + name + '</title><link rel="stylesheet" href="/style.css"><main><h1>' + name + '</h1><p>Round ' + round + '</p><p id="place"></p></main><script>document.getElementById("place").textContent = location.href; const hot = new WebSocket("ws://" + location.host + "/hot"); hot.onmessage = () => location.reload();</script>');
}).on('upgrade', (request, socket) => {
    const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + accept + '\\r\\n\\r\\n');
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket)).on('error', () => undefined).resume();
}).listen(port, '127.0.0.1');
`;

const servers = [];
const serve = (folder, port, name) => {
    const path = join(folder, 'dev-server.cjs');
    writeFileSync(path, SERVER);
    servers.push(spawn(process.execPath, [path, String(port), name], { cwd: folder, stdio: 'ignore' }));
};
process.on('exit', () => {
    for (const server of servers) server.kill();
});

await runChecks(85_000, async () => {
    await Promise.all([start('Studio', 9437, 'de'), start('Desk', 9438, 'de')]);
    sides.sort((a, b) => b.name.localeCompare(a.name));
    const [here, there] = sides;
    serve(join(there.home, 'Developer/projects/studio/coffee-shop/main'), SHOP, 'Coffee Shop');
    serve(join(here.home, 'Developer'), STRANGER, 'Stranger');
    await Promise.all(sides.map(readable));
    await pairBoth(here, there);
    check('connected', (await here.until(isConnected)) && (await there.until(isConnected)));
    const toggle = `[...document.querySelectorAll('.device-rows [role="switch"]')].at(1)`;
    await there.until(`!!${toggle}`);
    await there.run(`${toggle}.click()`);
    await here.run(`workspace.request('saveSettings', { panels: { steps: false, diff: false, preview: true } })`);
    const card = `[...document.querySelectorAll('.card.remote')].find((entry) => entry.textContent.includes('coffee-shop'))`;
    await here.until(`!!${card}`);
    await here.run(`document.querySelector('.settings [aria-label]:is(.panel-icon)').click()`);
    await sleep(500);
    const place = await here.run(`(() => { const { x, y, width, height } = ${card}.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await here.send('Input.dispatchMouseEvent', { type, ...place, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    check('the preview offers the dev server of the session', await here.until(`[...document.querySelectorAll('.remote-window .preview .repos button')].some((entry) => entry.textContent.includes(':${SHOP}'))`, 25_000), await here.run(`document.querySelector('.remote-window')?.innerText ?? 'no window'`));
    const page = `Promise.race([document.querySelector('.remote-window webview').executeJavaScript('document.body.innerText'), new Promise((done) => setTimeout(done, 1500, ''))])`;
    const says = (words) => here.until(`${page}.then((text) => text.includes(${JSON.stringify(words)}))`, 15_000);
    check('its page opens under its own address', (await says('Coffee Shop')) && (await says(`http://localhost:${SHOP}/`)), await here.run(page).catch(String));
    await sleep(700);
    await here.picture('v1-preview');
    await new Promise((done) => get(`http://127.0.0.1:${SHOP}/next`, (answer) => answer.resume().on('end', done)));
    check('it reloads through its web socket', await says('Round 2'), await here.run(page).catch(String));

    const go = (url) => here.run(`document.querySelector('.remote-window webview').loadURL('${url}').catch(() => undefined)`).catch(() => undefined);
    await go(`http://localhost:${STRANGER}/`);
    await sleep(800);
    check('a port that belongs to nothing there stays closed, although it is open on this computer', !(await here.run(page).catch(() => '')).includes('Stranger'));
    await go(`http://localhost:${SHOP}/`);
    await says('Coffee Shop');
    await there.run(`${toggle}.click()`);
    await here.until(`!document.querySelector('.remote-window')`);
    check('turned off: the window with the page is gone', await here.run(`!document.querySelector('webview')`));
});
