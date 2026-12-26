import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';

const SCRIPT = /^(dev|start|serve)(:[\w.:-]+)?$/;
const MANAGERS: [file: string, command: string][] = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['bun.lock', 'bun run'],
    ['bun.lockb', 'bun run'],
    ['yarn.lock', 'yarn'],
];

/** Commands from package.json that start something to look at. */
export function devScripts(repo: string): string[] {
    const manifest = readJson(join(repo, 'package.json'));
    const scripts = isFields(manifest) && isFields(manifest.scripts) ? Object.keys(manifest.scripts) : [];
    const manager = MANAGERS.find(([file]) => existsSync(join(repo, file)))?.[1] ?? 'npm run';
    return scripts.filter((name) => SCRIPT.test(name)).map((name) => `${manager} ${name}`);
}
