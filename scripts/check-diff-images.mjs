/*
 * Checks pictures in the diff between two real apps, for an own session and for one on the other device:
 * `pnpm build`, then `node scripts/check-diff-images.mjs [folder for pictures]`.
 * Runs invisibly with made-up data in throwaway folders, the installed app is not touched.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { sleep } from './demo-app.mjs';
import { check, isConnected, pairBoth, readable, runChecks, sides, start } from './two-apps.mjs';

/** A cup as a PNG with a transparent ground. `color` and `size` make another version of it. */
function cup(size, [red, green, blue], hasSteam) {
    const rows = [];
    for (let y = 0; y < size; y++) {
        const row = Buffer.alloc(1 + size * 4);
        for (let x = 0; x < size; x++) {
            const [u, v] = [x / size, y / size];
            const isCup = v > 0.42 && v < 0.82 && Math.abs(u - 0.44) < 0.26 - (v - 0.42) * 0.22;
            const ring = Math.hypot(u - 0.72, v - 0.56);
            const isSteam = hasSteam && v > 0.12 && v < 0.36 && [0.34, 0.46, 0.58].some((at) => Math.abs(u - at - Math.sin(v * 28) * 0.02) < 0.016);
            if (isCup || (ring > 0.07 && ring < 0.115 && u > 0.66) || isSteam || (v > 0.86 && v < 0.9 && Math.abs(u - 0.46) < 0.34)) row.set([red, green, blue, 255], 1 + x * 4);
        }
        rows.push(row);
    }
    const chunk = (name, data) => {
        const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
        const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
        length.writeUInt32BE(data.length);
        sum.writeUInt32BE(crc32(body));
        return Buffer.concat([length, body, sum]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(size, 0);
    head.writeUInt32BE(size, 4);
    head.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
const badge = (color, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80" width="160" height="80">\n  <rect width="160" height="80" rx="16" fill="${color}"/>\n  <circle cx="40" cy="40" r="18" fill="#fff"/>${extra}\n</svg>\n`;

await runChecks(85_000, async () => {
    await Promise.all([start('Studio', 9439, 'de'), start('Desk', 9440, 'de')]);
    sides.sort((a, b) => b.name.localeCompare(a.name));
    const [here, there] = sides;
    const repo = join(there.home, 'Developer/projects/studio/coffee-shop/main');
    const put = (path, data) => {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), data);
    };
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, stdio: 'ignore' });
    put('assets/logo.png', cup(220, [122, 74, 38], false));
    put('assets/old-logo.png', cup(160, [20, 20, 20], false));
    put('assets/cup.png', cup(120, [240, 240, 240], true));
    put('assets/badge.svg', badge('#7a4a26'));
    git('add', 'assets');
    git('commit', '-qm', 'Pictures of the shop');
    put('assets/logo.png', cup(320, [214, 120, 40], true));
    put('assets/new-logo.png', cup(240, [30, 130, 90], true));
    put('assets/badge.svg', badge('#1e825a', '\n  <script>document.title = "ran"; parent.ran = true</script>'));
    rmSync(join(repo, 'assets/old-logo.png'));
    mkdirSync(join(repo, 'assets/icons'));
    renameSync(join(repo, 'assets/cup.png'), join(repo, 'assets/icons/cup.png'));
    put('assets/broken.png', 'this is no picture\0');
    // Begins like a picture, so only drawing it shows that it is broken.
    put('assets/damaged.png', Buffer.concat([cup(200, [90, 90, 200], false).subarray(0, 12), Buffer.alloc(80, 0xff)]));
    put('assets/menu.pdf', '%PDF-1.7\0');

    await Promise.all(sides.map(readable));
    await pairBoth(here, there);
    check('connected', (await here.until(isConnected)) && (await there.until(isConnected)));
    const toggle = `[...document.querySelectorAll('.device-rows [role="switch"]')].at(1)`;
    await there.until(`!!${toggle}`);
    await there.run(`${toggle}.click()`);
    for (const side of sides) await side.run(`workspace.request('saveSettings', { panels: { steps: false, diff: true, preview: false } })`);
    const open = async (side, card) => {
        await side.until(`!!${card}`);
        await side.run(`document.querySelector('.settings [aria-label]:is(.panel-icon)')?.click()`);
        await sleep(500);
        const place = await side.run(`(() => { const { x, y, width, height } = ${card}.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()`);
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await side.send('Input.dispatchMouseEvent', { type, ...place, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    };
    const file = (path) => `document.querySelector('.view .diff [data-path="${path}"]')`;
    const facts = (path) => `[...(${file(path)}?.querySelectorAll('figcaption') ?? [])].map((entry) => entry.textContent).join(' | ')`;
    const show = (side, path) => side.run(`${file(path)}?.scrollIntoView({ block: 'start' })`);
    const look = async (side, name) => {
        const tabs = `[...document.querySelectorAll('.view .diff .choice button')]`;
        await side.until(`${tabs}.length > 1`);
        await side.run(`${tabs}.find((entry) => entry.textContent.includes('Alles Offene')).click()`);
        await side.until(`!!${file('assets/logo.png')}`);
        for (const [path, wanted, what] of [
            ['assets/logo.png', /^Vorher, 220 × 220, \d.* \| Nachher, 320 × 320, \d/, 'changed: before and after with size'],
            ['assets/new-logo.png', /^Neu, 240 × 240, \d[^|]*$/, 'new: only the new one'],
            ['assets/old-logo.png', /^Gelöscht, 160 × 160, \d[^|]*$/, 'deleted: only the old one, named as deleted'],
            ['assets/icons/cup.png', /^Unverändert, 120 × 120, \d[^|]*$/, 'only moved: once'],
            ['assets/badge.svg', /^Vorher, 160 × 80, \d.* \| Nachher, 160 × 80, \d/, 'SVG: as a picture'],
        ]) {
            await show(side, path);
            const isThere = await side.until(`${wanted}.test(${facts(path)})`, 8000);
            check(`${name}, ${what}`, isThere, await side.run(facts(path)));
        }
        check(`${name}, SVG: its lines are there as well, and nothing in it ran`, await side.until(`${file('assets/badge.svg')}.querySelectorAll('.line.add').length > 0 && !window.ran && document.title !== 'ran'`));
        for (const [path, wanted, what] of [
            ['assets/broken.png', 'Das Bild lässt sich nicht lesen.', 'no picture inside'],
            ['assets/damaged.png', 'Das Bild lässt sich nicht lesen.', 'damaged'],
            ['assets/menu.pdf', 'Kein Text, deshalb ohne Vorschau.', 'any other file: the note as before'],
        ]) {
            await show(side, path);
            const hint = `(${file(path)}?.querySelector('.hint')?.textContent ?? '')`;
            check(`${name}, ${what}`, await side.until(`${hint} === '${wanted}' && !${file(path)}.querySelector('figure')`, 8000), await side.run(`${file(path)}?.innerText`));
        }
        await show(side, 'assets/logo.png');
        await side.until(`${file('assets/logo.png')}.querySelectorAll('img').length === 2`);
        await sleep(300);
    };
    await open(there, `document.querySelector('.card[data-id*="11111111-1111"]:not(.remote)')`);
    await look(there, 'own session');
    await there.picture('i1-changed');
    await show(there, 'assets/new-logo.png');
    await sleep(500);
    await there.picture('i2-new-deleted');
    await show(there, 'assets/logo.png');
    await there.until(`${file('assets/logo.png')}.querySelectorAll('img').length === 2`);
    await there.run(`${file('assets/logo.png')}.querySelectorAll('.picture')[1].click()`);
    check('a click enlarges it', await there.until(`/Nachher/.test(document.querySelector('.gallery footer')?.textContent)`));
    await sleep(300);
    check('also a small one', await there.run(`document.querySelector('.gallery img').offsetHeight > 500`));
    await there.picture('i3-large');
    await there.run(`document.querySelector('.gallery').click()`);

    await show(there, 'assets/badge.svg');
    await there.until(`${file('assets/badge.svg')}.querySelectorAll('img').length === 2`);
    await sleep(400);
    await there.picture('i6-svg-moved');

    await open(here, `document.querySelector('.card.remote[data-id*="11111111-1111"]')`);
    await here.until(`!!document.querySelector('.remote-window .diff')`);
    await look(here, 'other device');
    await here.picture('i4-remote');
    await here.run(`workspace.request('saveSettings', { theme: 'plain' })`);
    await here.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await sleep(500);
    await here.picture('i4b-light');
    await here.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 950, deviceScaleFactor: 1, mobile: false });
    await sleep(700);
    await here.picture('i5-narrow');
    const places = `[...${file('assets/logo.png')}.querySelectorAll('figure')].map((entry) => entry.getBoundingClientRect())`;
    check('below each other where it is narrow', await here.run(`(() => { const [one, two] = ${places}; return two.top >= one.bottom; })()`), await here.run(`${places}.map(({ top, left, width }) => [top, left, width])`));
    await here.run(`[...document.querySelectorAll('.view .diff .choice button')].find((entry) => entry.textContent.includes('Letzter Commit')).click()`);
    check('the last commit shows its own version, not the one in the folder', await here.until(`/^Neu, 220 × 220/.test(${facts('assets/logo.png')})`), await here.run(facts('assets/logo.png')));

    for (let index = 0; index < 250; index++) put(`assets/many/${String(index).padStart(3, '0')}.png`, cup(40 + (index % 7) * 8, [index, 120, 200], false));
    await there.until(`${file('assets/many/200.png')} !== null`, 15_000);
    await show(there, 'assets/many/100.png');
    await there.until(`${file('assets/many/100.png')}.querySelector('img') !== null`, 8000);
    const loaded = await there.run(`document.querySelectorAll('.view .image-diff img').length`);
    check(`of 250 more only those nearby are loaded, ${loaded} right now`, loaded > 0 && loaded < 40, loaded);
});
