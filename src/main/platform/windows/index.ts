import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import { win32 } from 'node:path';
import { APP_NAME } from '../../../shared/product.ts';
import type { Platform } from '../platform.ts';
import { claude } from './claude.ts';
import { disks, otherRoots } from './disks.ts';
import { installedEditors, openEditor } from './editors.ts';
import { stopHelper } from './helper.ts';
import { machine, releaseFiles } from './release.ts';
import { folders, isServer, list, listeners, load } from './processes.ts';
import { programs, shell } from './shell.ts';

/** Git writes `C:/x`, Windows `C:\x`, and some programs a small letter for the drive. */
const tidy = (path: string) => (/^[A-Za-z]:[\\/]/.test(path) ? win32.normalize(path).replace(/^[a-z]/, (drive) => drive.toUpperCase()).replace(/(?<=[^:])\\$/, '') : path);

const spelled = new Map<string, string>();

function readSpelling(path: string): string | undefined {
    try {
        return realpathSync.native(path);
    } catch {
        return undefined;
    }
}

/**
 * The one spelling of a path. Windows finds `e:/projects` under `E:\\Projects` as well, but for us these would be two projects.
 * What leads somewhere else through a link keeps its own name.
 */
export function nativePath(path: string, onDisk: (path: string) => string | undefined = readSpelling): string {
    const plain = tidy(path);
    if (!/^[A-Z]:\\/.test(plain)) return path;
    const known = spelled.get(plain);
    if (known) return known;
    const found = onDisk(plain);
    // What does not exist yet may get its spelling later.
    if (!found) return plain;
    const right = tidy(found);
    const result = right.toLowerCase() === plain.toLowerCase() ? right : plain;
    spelled.set(plain, result);
    return result;
}

async function sizeOf(path: string): Promise<number> {
    const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
    let size = 0;
    for (const entry of entries) {
        const full = win32.join(path, entry.name);
        if (entry.isDirectory()) size += await sizeOf(full);
        else if (entry.isFile()) size += (await lstat(full).catch(() => undefined))?.size ?? 0;
    }
    return size;
}

function folderOf(executable: string): string {
    return win32.basename(executable).toLowerCase() === `${APP_NAME.toLowerCase()}.exe` ? win32.dirname(executable) : '';
}

function openDocker(): Promise<void> {
    return new Promise((resolve, reject) => {
        const child = spawn(win32.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Docker\\Docker\\Docker Desktop.exe'), [], { detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => {
            child.unref();
            resolve();
        });
    });
}

export const windows: Platform = {
    programs,
    shell,
    processes: { list, load, listeners, folders, isServer, stop: stopHelper },
    files: { sizeOf, disks, otherRoots, native: (path) => nativePath(path) },
    editors: { installed: () => installedEditors(), open: openEditor },
    claude,
    // With a terminal Windows also ends what runs in it. Programs with a window of their own belong to the person.
    app: { folderOf, executableOf: (bundle) => win32.join(bundle, `${APP_NAME}.exe`), release: releaseFiles, machine, leftovers: () => ({ look: async () => [], kill: () => undefined, sleep: async () => undefined, now: () => Date.now() }) },
    setup: {
        // The account often only has a short name, so rather none.
        firstName: () => '',
        hasGit: async () => true,
        install: { claude: 'irm https://claude.ai/install.ps1 | iex', git: 'winget install --id Git.Git -e', github: 'winget install --id GitHub.cli -e; gh auth login', docker: 'winget install --id Docker.DockerDesktop -e' },
    },
    openDocker,
};
