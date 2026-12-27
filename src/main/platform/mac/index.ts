import { execFileSync } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { APP_NAME } from '../../../shared/product.ts';
import { run } from '../../lib/run.ts';
import type { Platform } from '../platform.ts';
import { claude } from './claude.ts';
import { installedEditors, openEditor } from './editors.ts';
import { leftoverSteps } from './leftovers.ts';
import { machine, releaseFiles } from './release.ts';
import { folders, list, listeners, load } from './processes.ts';
import { programs, shell } from './shell.ts';

const COUNTING_TAKES = 300_000;

let ownFirstName: string | undefined;

function firstName(): string {
    if (ownFirstName !== undefined) return ownFirstName;
    try {
        ownFirstName = execFileSync('/usr/bin/id', ['-F'], { timeout: 2000 }).toString().trim().split(/\s+/)[0] ?? '';
    } catch {
        ownFirstName = '';
    }
    return ownFirstName;
}

async function sizeOf(path: string): Promise<number> {
    const output = await run('/usr/bin/du', ['-sk', path], { accept: [1], timeout: COUNTING_TAKES }).catch(() => '');
    return Number(/^\d+/.exec(output)?.[0] ?? 0) * 1024;
}

async function disks() {
    const { bavail, blocks, bsize } = await statfs('/System/Volumes/Data').catch(() => statfs('/'));
    return [{ name: '', free: bavail * bsize, total: blocks * bsize }];
}

function folderOf(executable: string): string {
    const outer = resolve(dirname(executable), '../..');
    return basename(outer) === `${APP_NAME}.app` ? outer : '';
}

export const mac: Platform = {
    programs,
    shell,
    processes: { list, load, listeners, folders, isServer: () => true, stop: () => undefined },
    files: { sizeOf, disks, otherRoots: async () => [], native: (path) => path },
    editors: { installed: () => installedEditors(), open: openEditor },
    claude,
    app: { folderOf, executableOf: (bundle) => join(bundle, 'Contents/MacOS', APP_NAME), release: releaseFiles, machine, leftovers: (executable) => leftoverSteps(`${dirname(dirname(executable))}/`) },
    setup: {
        firstName,
        // Without the tools of Xcode, `git` opens a dialog for installing them.
        hasGit: () => run('/usr/bin/xcode-select', ['-p'], { timeout: 10_000 }).then(() => true, () => false),
        install: { claude: 'curl -fsSL https://claude.ai/install.sh | bash', git: 'xcode-select --install', github: 'brew install gh && gh auth login', docker: 'brew install --cask docker' },
    },
    openDocker: async () => void (await run('open', ['-ga', 'Docker'])),
};
