/* node-pty 1.1 packs its helper file without execute permission, then no terminal starts on macOS. On Windows there is no such file. */
import { chmodSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const folder = join(import.meta.dirname, '../node_modules/node-pty/prebuilds');
for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    const helper = join(folder, name, 'spawn-helper');
    if (existsSync(helper)) chmodSync(helper, 0o755);
}
