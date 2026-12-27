/* Renders all variations of a style without speakers into a stereo WAV file, 10 seconds per level, and checks level and silence: `node scripts/render-music.mjs rock <file.wav>`. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { build } from 'vite';

const style = process.argv[2] ?? 'lofi';
const target = resolve(process.argv[3] ?? `${style}.wav`);
const folder = mkdtempSync(join(tmpdir(), 'musik-'));
try {
    const live = resolve(import.meta.dirname, '../src/renderer/music/live');
    writeFileSync(join(folder, 'entry.ts'), `export { LiveEngine } from ${JSON.stringify(`${live}/LiveEngine.ts`)};\nexport { STYLES } from ${JSON.stringify(`${live}/styles.ts`)};`);
    await build({ configFile: false, logLevel: 'warn', publicDir: false, build: { outDir: folder, emptyOutDir: false, lib: { entry: join(folder, 'entry.ts'), formats: ['iife'], name: 'Music', fileName: () => 'music.js' } } });
    writeFileSync(join(folder, 'index.html'), '<meta charset="utf-8"><script src="music.js"></script>');
    writeFileSync(join(folder, 'package.json'), '{"main":"main.cjs"}');
    writeFileSync(join(folder, 'main.cjs'), `
const { app, BrowserWindow } = require('electron');
app.setPath('userData', ${JSON.stringify(join(folder, 'data'))});
setTimeout(() => app.exit(1), 50000);
app.whenReady().then(async () => {
    const page = new BrowserWindow({ show: false });
    await page.loadFile('index.html');
    const { wav, parts } = await page.webContents.executeJavaScript(\`(${render.toString()})(${JSON.stringify(style)})\`);
    require('node:fs').writeFileSync(${JSON.stringify(target)}, Buffer.from(wav, 'base64'));
    console.log(JSON.stringify(parts));
    app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });`);
    const { stdout, stderr, status } = spawnSync(electron, [folder], { encoding: 'utf8' });
    const line = stdout.split('\n').find((entry) => entry.startsWith('['));
    if (status !== 0 || !line) throw new Error(stderr || 'No result');
    const parts = JSON.parse(line);
    for (const { variant, energy, loud, peak, sides } of parts) console.log(`${style}, ${variant}, level ${energy}: average ${loud.toFixed(1)} dB, peak ${peak.toFixed(1)} dB, sides ${sides < -90 ? 'none' : `${sides.toFixed(1)} dB`}`);
    if (parts.some(({ loud, peak }) => peak > -0.5 || loud < -45)) throw new Error('Distorted or too quiet.');
    console.log(target);
} finally {
    rmSync(folder, { recursive: true, force: true });
}

/** Runs in the page. */
async function render(id) {
    const RATE = 44100;
    const PART = 10;
    const style = Music.STYLES.find((entry) => entry.id === id);
    const db = (value) => 20 * Math.log10(value || 1e-9);
    const parts = [];
    const { variants } = style.score;
    const data = new Float32Array(2 * RATE * PART * 4 * variants.length);
    for (const [index, variant] of variants.entries()) {
        const context = new OfflineAudioContext(2, RATE * PART * 4, RATE);
        const engine = new Music.LiveEngine(context, { ...style, score: { ...style.score, variants: [variant] } }, 7);
        engine.setVolume(1);
        // Bar by bar as in the program: with all notes at once the computer would be busy for much longer.
        const write = (at) => {
            engine.setEnergy(Math.min(3, Math.floor(at / PART)));
            engine.fill(at + 1);
        };
        write(0);
        for (let at = 0.5; at < PART * 4; at += 0.5) void context.suspend(at).then(() => {
            write(at);
            void context.resume();
        });
        const buffer = await context.startRendering();
        const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
        const start = index * left.length;
        for (let at = 0; at < left.length; at++) {
            data[2 * (start + at)] = left[at];
            data[2 * (start + at) + 1] = right[at];
        }
        for (const energy of [0, 1, 2, 3]) {
            const [from, to] = [(energy * PART + 2) * RATE, (energy + 1) * PART * RATE];
            let [sum, difference, peak] = [0, 0, 0];
            for (let at = from; at < to; at++) {
                sum += (left[at] ** 2 + right[at] ** 2) / 2;
                difference += ((left[at] - right[at]) / 2) ** 2;
                peak = Math.max(peak, Math.abs(left[at]), Math.abs(right[at]));
            }
            parts.push({ variant: variant.name, energy, loud: db(Math.sqrt(sum / (to - from))), peak: db(peak), sides: db(Math.sqrt(difference / (to - from))) });
        }
    }
    const bytes = new DataView(new ArrayBuffer(44 + data.length * 2));
    const word = (at, text) => [...text].forEach((sign, index) => bytes.setUint8(at + index, sign.charCodeAt(0)));
    word(0, 'RIFF'); bytes.setUint32(4, 36 + data.length * 2, true); word(8, 'WAVEfmt '); bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 2, true);
    bytes.setUint32(24, RATE, true); bytes.setUint32(28, RATE * 4, true); bytes.setUint16(32, 4, true); bytes.setUint16(34, 16, true); word(36, 'data'); bytes.setUint32(40, data.length * 2, true);
    data.forEach((value, index) => bytes.setInt16(44 + index * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
    const raw = new Uint8Array(bytes.buffer);
    let text = '';
    for (let at = 0; at < raw.length; at += 8192) text += String.fromCharCode(...raw.subarray(at, at + 8192));
    return { wav: btoa(text), parts };
}
