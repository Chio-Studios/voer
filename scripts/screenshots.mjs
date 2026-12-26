/*
 * Takes the README pictures again: `pnpm build`, then `node scripts/screenshots.mjs [folder]`.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { root, sleep, withDemo } from './demo-app.mjs';

/** As on a laptop, only the map as on a wide monitor. */
const SIZE = { width: 1600, height: 1000 };
const WIDE = { width: 2200, height: 1100 };
const WIDEST = 2400;
const images = resolve(process.argv[2] ?? join(root, 'docs/images'));

/** `sips` writes an eXIf part into every picture. */
function withoutMetadata(png) {
    const kept = [png.subarray(0, 8)];
    for (let at = 8; at < png.length; ) {
        const end = at + 12 + png.readUInt32BE(at);
        if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'sRGB', 'iCCP', 'gAMA', 'cHRM', 'tRNS'].includes(png.toString('latin1', at + 4, at + 8))) kept.push(png.subarray(at, end));
        at = end;
    }
    return Buffer.concat(kept);
}

await withDemo({ port: 9417, scale: 2 }, async ({ send, click, resize, settle }) => {
    const shoot = async (name) => {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        const path = join(images, `${name}.png`);
        writeFileSync(path, Buffer.from(data, 'base64'));
        execFileSync('/usr/bin/sips', ['--resampleWidth', String(WIDEST), path], { stdio: 'ignore' });
        writeFileSync(path, withoutMetadata(readFileSync(path)));
        console.log(name);
    };
    const find = async (words) => {
        await click('.topbar button', 'Search');
        await click('[role="option"]', words);
    };
    mkdirSync(images, { recursive: true });

    await settle(WIDE);
    await shoot('map');

    await resize(SIZE);
    await find('coffee-shop');
    await sleep(2500);
    await shoot('project');
    await click('.topbar button[aria-label="Overview"]', '');
    await sleep(1500);
    await shoot('overview');
});
process.exit(0);
