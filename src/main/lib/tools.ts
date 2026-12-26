import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { run } from './run.ts';

const MARK = '__PATH__';
const USUAL = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', join(homedir(), '.local/bin'), join(homedir(), '.docker/bin'), '/Applications/Docker.app/Contents/Resources/bin'];

export const loginShell = (shell = process.env.SHELL ?? '') => (/\/(zsh|bash)$/.test(shell) ? shell : '/bin/zsh');

export function mergePaths(...paths: string[]): string {
    return [...new Set(paths.flatMap((path) => path.split(delimiter)).filter((folder) => folder.startsWith('/')))].join(delimiter);
}

export function findTool(name: string, path = process.env.PATH ?? ''): string | undefined {
    return mergePaths(path, USUAL.join(delimiter))
        .split(delimiter)
        .map((folder) => join(folder, name))
        .find((file) => existsSync(file));
}

export async function loadLoginPath(): Promise<void> {
    const output = await run(loginShell(), ['-lic', `printf '\\n${MARK}%s\\n' "$PATH"`], { timeout: 10_000 }).catch(() => '');
    const found = output.split('\n').findLast((line) => line.startsWith(MARK))?.slice(MARK.length) ?? '';
    process.env.PATH = mergePaths(found, process.env.PATH ?? '', USUAL.join(delimiter));
}
