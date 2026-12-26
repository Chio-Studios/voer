/*
 * Turns the icons in assets/icons into pictures, only needed after changing one: node scripts/icons.mjs
 * Uses the project's Electron, no other tool has to be installed. The small drawings are for 64 pixels and less.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const folder = resolve(import.meta.dirname, '../assets/icons');
const work = mkdtempSync(join(tmpdir(), 'vor-icons-'));
writeFileSync(join(work, 'package.json'), '{"main":"main.cjs"}');
writeFileSync(
    join(work, 'main.cjs'),
    `const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync } = require('node:fs');
app.dock?.hide();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
    const window = new BrowserWindow({ width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
    for (const name of ['mask', 'guardian', 'beam']) for (const kind of ['', '-small']) {
        const path = ${JSON.stringify(folder)} + '/' + name + kind;
        await window.loadURL('data:text/html;base64,' + Buffer.from('<style>body{margin:0}svg{display:block;width:1024px;height:1024px}</style>' + readFileSync(path + '.svg', 'utf8')).toString('base64'));
        await new Promise((done) => setTimeout(done, 400));
        const picture = await window.webContents.capturePage();
        writeFileSync(path + '.png', picture.resize(kind ? { width: 128, height: 128, quality: 'best' } : { width: 1024, height: 1024, quality: 'best' }).toPNG());
        console.log(name + kind, picture.getSize().width);
    }
    app.quit();
});`,
);
execFileSync(createRequire(import.meta.url)('electron'), [work], { stdio: ['ignore', 'inherit', 'ignore'] });
