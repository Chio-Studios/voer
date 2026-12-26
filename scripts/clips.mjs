/*
 * Records the README clips again: `pnpm build`, then `node scripts/clips.mjs [folder] [name …]`. Needs ffmpeg and img2webp.
 * With KEEP=1 the single frames stay next to the clip.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { root, sleep, withDemo } from './demo-app.mjs';

const SIZE = { width: 1500, height: 844 };
const OUT_WIDTH = 1280;
const RATE = 30;
const STEP = 1000 / 60;
const CTRL = 2;
const POINTER = `<svg style="transform-origin:5px 3px" width="30" height="30" viewBox="0 0 30 30"><path d="M5 3v20l5.4-4.8 3.6 8 3.6-1.6-3.6-7.8H21z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

const [folder = join(root, 'docs/images'), ...wanted] = process.argv.slice(2);
const target = resolve(folder);

const openSession = async ({ click }, title) => {
    await click('.topbar button', 'Search');
    await click('[role="option"]', title);
    await sleep(1500);
};

/** `prepare` is not in the picture. */
const CLIPS = {
    intro: {
        size: { width: 2000, height: 1050 },
        play: async ({ run }) => {
            await run(`document.getElementById('demo-hand').hidden = true`);
            await run(`dispatchEvent(new Event('play-intro'))`);
            await sleep(7200);
        },
    },
    zoom: {
        play: async ({ hand }) => {
            await hand.rest(500);
            await hand.to(await hand.card('Cart with free shipping'));
            await hand.zoom(-1, 2400, 0.5);
            await hand.rest(1700);
            await hand.zoom(1, 1700, 0.75);
            await hand.rest(300);
            await hand.to(await hand.card('coffee-shop'));
            await hand.zoom(-1, 2400, 0.5);
            await hand.rest(1500);
            await hand.zoom(1, 1700, 0.75);
            await hand.to(hand.start);
            await hand.rest(300);
        },
    },
    views: {
        size: { width: 2000, height: 1050 },
        play: async ({ hand }) => {
            await hand.rest(500);
            // The orbit starts with what the mouse was on last, on the way to its button that would be something else.
            await hand.to(await hand.card('coffee-shop'));
            await hand.rest(700);
            await hand.type('v');
            await hand.rest(2300);
            for (const name of ['Grid', 'Table', 'Map']) {
                await hand.click('main button', name);
                await hand.rest(name === 'Map' ? 1500 : 2300);
            }
        },
    },
    work: {
        size: { width: 2200, height: 1080 },
        out: 1600,
        prepare: async (demo) => {
            await demo.showPanels({ preview: true });
            await openSession(demo, 'Cart with');
            await demo.askApp('show_preview', { url: demo.shop, title: 'Cart' });
            await sleep(2500);
        },
        play: async ({ hand }) => {
            await hand.rest(400);
            await hand.click('.layer:not([hidden]) .xterm-screen', '', { x: 0.4, y: 0.82 });
            await hand.type('Add a field for vouchers to the cart.');
            await hand.rest(300);
            await hand.press('Enter');
            await hand.rest(13_500);
        },
    },
    mark: {
        size: { width: 1600, height: 1000 },
        prepare: async (demo) => {
            await demo.showPanels({ diff: false, preview: true });
            await openSession(demo, 'Cart with');
            await demo.askApp('show_preview', { url: demo.shop, title: 'Cart' });
            await sleep(2500);
        },
        play: async ({ hand, run }) => {
            await hand.rest(400);
            await hand.click('.layer:not([hidden]) button', 'Mark');
            await hand.rest(300);
            await hand.click('.layer:not([hidden]) webview', '', await run(`document.querySelector('.layer:not([hidden]) webview').executeJavaScript('(() => { const { top, height } = document.getElementById("checkout").getBoundingClientRect(); return { x: 0.5, y: (top + height / 2) / innerHeight }; })()')`));
            await hand.rest(700);
            await hand.type('Make this green');
            await hand.rest(400);
            await hand.press('Enter');
            await hand.rest(6000);
        },
    },
    issue: {
        size: { width: 1600, height: 900 },
        play: async ({ hand, until }) => {
            await hand.rest(400);
            await hand.click('.topbar button[aria-label="GitHub"]', '');
            await hand.rest(900);
            await hand.click('.task-card:has(.task-title) .task-foot button', 'Start', { inside: 'Map does not load offline' });
            await hand.rest(700);
            await hand.click('[role="menuitem"], .menu button', 'orktree');
            await until(`!!document.querySelector('.layer:not([hidden]) .xterm-screen')`);
            await hand.rest(3600);
            await hand.press('Enter');
            await hand.rest(7500);
        },
    },
    prompt: {
        size: { width: 1600, height: 900 },
        prepare: async (demo) => {
            // Already loaded, so that it does not open empty.
            await openSession(demo, 'Push for');
            await openSession(demo, 'Cart with');
        },
        play: async ({ hand }) => {
            await hand.rest(500);
            await hand.click('.claude-bar button', 'prompt');
            await hand.rest(900);
            await hand.click('.handover-prompts button', 'Give to a session');
            await hand.rest(1100);
            await hand.click('.handover .team-row', 'Push for new orders');
            await hand.rest(3500);
        },
    },
};

/** Always the same chance, so that a clip looks the same when it is recorded again. */
function createChance(seed) {
    let state = seed;
    return (from = 0, to = 1) => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return from + (state / 4294967296) * (to - from);
    };
}

/** How a hand speeds up and slows down: no jerk at either end. */
const reach = (share) => {
    const at = Math.min(1, Math.max(0, share));
    return at ** 3 * (10 - 15 * at + 6 * at * at);
};

/** The way of a hand: a slight bow, most of it quickly, and a slow last bit up to the goal. */
function wayOf(from, goal, chance) {
    const [dx, dy] = [goal.x - from.x, goal.y - from.y];
    const distance = Math.hypot(dx, dy);
    const bow = distance * chance(0.04, 0.1) * (chance() < 0.5 ? -1 : 1);
    const wobble = Math.min(1.6, distance / 220);
    const phase = chance(0, 6);
    const last = chance(0.03, 0.07);
    return (share) => {
        const done = (1 - last) * reach(share ** 0.86 / 0.84) + last * reach((share - 0.5) / 0.5);
        const side = Math.sin(Math.PI * done ** 0.9) * bow + Math.sin(phase + share * 9) * wobble * Math.sin(Math.PI * share);
        return { x: from.x + dx * done - (dy / (distance || 1)) * side, y: from.y + dy * done + (dx / (distance || 1)) * side };
    };
}

/** A mouse and a keyboard that behave as if somebody used them, in window pixels. */
function createHand({ send, run }, start) {
    let place = { ...start };
    const chance = createChance(7);
    const during = async (ms, work) => {
        const begun = performance.now();
        for (let at = 0; at < ms; at = performance.now() - begun) {
            await work(at / ms);
            await sleep(STEP);
        }
    };
    const follow = async (way, ms) => {
        // The picture of the mouse moves by itself in the page, it does not depend on how fast the messages arrive.
        const steps = Math.ceil(ms / 8);
        const frames = Array.from({ length: steps + 1 }, (_, index) => way(index / steps)).map(({ x, y }) => ({ translate: `${(x - 5).toFixed(2)}px ${(y - 3).toFixed(2)}px` }));
        await run(`void document.getElementById('demo-hand').animate(${JSON.stringify(frames)}, { duration: ${ms}, fill: 'forwards' })`);
        await during(ms, (share) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...way(share) }));
        place = way(1);
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...place });
    };
    const to = (goal) => follow(wayOf(place, goal, chance), 420 + 185 * Math.log2(Math.hypot(goal.x - place.x, goal.y - place.y) / 40 + 1));
    const press = (isDown) => run(`void document.getElementById('demo-hand').firstElementChild.animate([{ scale: ${isDown ? 0.86 : 1} }], { duration: 90, fill: 'forwards', easing: 'ease-out' })`);
    const find = async (selector, words, { x = 0.5, y = 0.5, inside = '' } = {}) => {
        const spot = await run(`(() => { const found = [...document.querySelectorAll(${JSON.stringify(selector)})].find((entry) => entry.getClientRects().length && entry.textContent.includes(${JSON.stringify(words)}) && (entry.closest('.task-card') ?? entry).textContent.includes(${JSON.stringify(inside)})); if (!found) return null; const { left, top, width, height } = found.getBoundingClientRect(); return { x: left + width * ${x}, y: top + height * ${y}, width, height }; })()`);
        if (!spot) throw new Error(`Not found: ${selector} “${words}” ${inside}`);
        return spot;
    };
    return {
        start,
        rest: sleep,
        to,
        card: async (title) => {
            const spot = await run(`(() => { const card = [...document.querySelectorAll('.map .card')].find((entry) => entry.querySelector('.title')?.textContent === ${JSON.stringify(title)}); if (!card) return null; const { left, top, width, height } = card.getBoundingClientRect(); return { x: left + width * 0.55, y: top + height * 0.42 }; })()`);
            if (!spot) throw new Error(`No card “${title}”`);
            return spot;
        },
        /** -1 goes in, 1 goes out. */
        zoom: (way, ms, strength = 1) => during(ms, (share) => send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...place, deltaX: 0, deltaY: way * 26 * strength * Math.sin(Math.PI * Math.min(1, share + 0.08)), modifiers: CTRL })),
        click: async (selector, words, where) => {
            const { x, y, width, height } = await find(selector, words, where);
            // Nobody hits the exact middle.
            await to(where?.x ? { x, y } : { x: x + width * chance(-0.18, 0.18), y: y + height * chance(-0.15, 0.2) });
            await sleep(chance(120, 260));
            await press(true);
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...place, button: 'left', clickCount: 1 });
            await sleep(chance(80, 120));
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...place, button: 'left', clickCount: 1 });
            await press(false);
        },
        type: async (text) => {
            for (const key of text) {
                await send('Input.dispatchKeyEvent', { type: 'keyDown', text: key, key });
                await send('Input.dispatchKeyEvent', { type: 'keyUp', key });
                await sleep(key === ' ' ? chance(70, 130) : chance(32, 85));
            }
        },
        press: async (key) => {
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: 13, text: '\r' });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: 13 });
        },
    };
}

async function record({ send, on }, work) {
    const frames = [];
    on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
        frames.push({ data, at: metadata.timestamp });
        void send('Page.screencastFrameAck', { sessionId });
    });
    await send('Page.startScreencast', { format: 'jpeg', quality: 95, everyNthFrame: 1, maxWidth: 2600, maxHeight: 2600 });
    await work();
    await send('Page.stopScreencast');
    return frames;
}

function write(name, frames, width) {
    const place = mkdtempSync(join(tmpdir(), 'voer-clip-'));
    const list = frames.map(({ data, at }, index) => {
        const shot = join(place, `${String(index).padStart(5, '0')}.jpg`);
        writeFileSync(shot, Buffer.from(data, 'base64'));
        return `file '${shot}'\nduration ${Math.max(0.001, (frames[index + 1]?.at ?? at + 0.05) - at).toFixed(4)}`;
    });
    writeFileSync(join(place, 'list.txt'), list.join('\n'));
    const file = join(target, `${name}.webp`);
    const still = join(place, 'still');
    mkdirSync(still);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(place, 'list.txt'), '-vf', `fps=${RATE},scale=${width}:-2:flags=lanczos`, join(still, '%05d.png')]);
    const pictures = readdirSync(still).sort().map((file) => join(still, file));
    execFileSync('img2webp', ['-loop', '0', '-min_size', '-lossy', '-q', '70', '-m', '4', '-d', String(Math.round(1000 / RATE)), ...pictures, '-o', file], { stdio: 'ignore' });
    const kept = join(target, `${name}-frames`);
    rmSync(kept, { recursive: true, force: true });
    if (process.env.KEEP) cpSync(still, kept, { recursive: true });
    rmSync(place, { recursive: true, force: true });
    console.log(`${name}: ${frames.length} frames, ${((frames.at(-1).at - frames[0].at) || 0).toFixed(1)} s, ${(statSync(file).size / 1e6).toFixed(1)} MB`);
}

mkdirSync(target, { recursive: true });
for (const [index, [name, { size = SIZE, out = OUT_WIDTH, prepare, play }]] of Object.entries(CLIPS).entries()) {
    if (wanted.length > 0 && !wanted.includes(name)) continue;
    // Ports of their own, so that several can be recorded at the same time.
    const frames = await withDemo({ port: 9420 + index, scale: 2, shopPort: 4173 + index }, async (demo) => {
        await demo.settle(size);
        await prepare?.(demo);
        await demo.run(`document.body.append(Object.assign(document.createElement('div'), { id: 'demo-hand', innerHTML: ${JSON.stringify(POINTER)}, style: 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none;filter:drop-shadow(0 2px 4px #0009)' }))`);
        const start = { x: size.width * 0.5, y: size.height * 0.86 };
        const hand = createHand(demo, start);
        await hand.to(start);
        await sleep(300);
        try {
            return await record(demo, () => play({ ...demo, hand }));
        } catch (error) {
            writeFileSync(join(target, `${name}-stopped.png`), Buffer.from((await demo.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
            throw error;
        }
    });
    write(name, frames, out);
}
process.exit(0);
