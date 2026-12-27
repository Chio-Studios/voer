/* Packs assets/icons/voer.ico for Windows from the pictures of the mask, only needed after changing them: node scripts/ico.mjs (Mac) */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const icons = resolve(import.meta.dirname, '../assets/icons');
const work = mkdtempSync(join(tmpdir(), 'voer-ico-'));
const pictures = [16, 24, 32, 48, 64, 128, 256].map((size) => {
    const path = join(work, `${size}.png`);
    execFileSync('/usr/bin/sips', ['-z', String(size), String(size), join(icons, `mask${size > 64 ? '' : '-small'}.png`), '--out', path], { stdio: 'ignore' });
    return { size, data: readFileSync(path) };
});
rmSync(work, { recursive: true });

const head = Buffer.alloc(6 + 16 * pictures.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(pictures.length, 4);
let at = head.length;
for (const [index, { size, data }] of pictures.entries()) {
    const entry = 6 + 16 * index;
    // 0 stands for 256.
    head.writeUInt8(size % 256, entry);
    head.writeUInt8(size % 256, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(data.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += data.length;
}
writeFileSync(join(icons, 'voer.ico'), Buffer.concat([head, ...pictures.map(({ data }) => data)]));
