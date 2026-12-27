import { execFileSync } from 'node:child_process';
import { renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { APP_NAME } from '../../../shared/product.ts';
import { run } from '../../lib/run.ts';
import { SpokenError, t } from '../../../texts/index.ts';
import type { ReleaseFiles, SwapMachine } from '../platform.ts';

/** The team that signs the app. Whoever takes over the account on GitHub still cannot sign with it. */
const TEAM = '6CDFVV2ZX7';
const ID = 'de.chio-studios.voer';

/** Genuine means: complete, signed by us, checked by Apple, and the version it claims to be. */
export async function checkApp(app: string, version: string): Promise<void> {
    const refuse = () => new SpokenError(() => t.app.downloadIsNotGenuine);
    const requirement = `=identifier "${ID}" and anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "${TEAM}" and notarized`;
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--check-notarization', '-R', requirement, app], { timeout: 120_000 }).catch(() => Promise.reject(refuse()));
    const own = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents/Info.plist')]).catch(() => '');
    if (own.trim() !== version) throw refuse();
}

export const releaseFiles: ReleaseFiles = {
    fileOf: (version, arch) => `${APP_NAME}-${version}-${arch}.zip`,
    folder: `${APP_NAME}.app`,
    // The signature from Apple is in the app itself.
    isSealed: false,
    unpack: async (archive, place) => void (await run('/usr/bin/ditto', ['-x', '-k', archive, place], { timeout: 120_000 })),
    check: checkApp,
};

const copy = (from: string, to: string) => void execFileSync('/bin/cp', ['-R', from, to]);

export const machine: SwapMachine = {
    // The search of macOS skips folders with this ending, otherwise the app would show up twice.
    backup: `before.noindex/${APP_NAME}.app`,
    isApp: (path) => basename(path) === `${APP_NAME}.app`,
    list: () => {
        const lines = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,command='], { maxBuffer: 64 * 1024 * 1024 }).toString().split('\n');
        return lines.flatMap((line) => {
            const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
            return match ? [{ pid: Number(match[1]), parent: Number(match[2]), program: match[3] ?? '' }] : [];
        });
    },
    isFrom: (program, bundle) => program.startsWith(`${bundle}/Contents/MacOS/`),
    quit: (pid) => void process.kill(pid, 'SIGTERM'),
    keep: copy,
    /** First completely beside it, then in one step: there is never half an app in the place of the old one. */
    place: (from, target) => {
        const beside = `${target}.new`;
        rmSync(beside, { recursive: true, force: true });
        copy(from, beside);
        rmSync(target, { recursive: true, force: true });
        renameSync(beside, target);
    },
    start: (bundle, env) => {
        // `open` passes on the environment, a test folder of this process must not end up in the real app.
        const { VOER_DATA: _data, ...own } = process.env;
        execFileSync('/usr/bin/open', ['-n', bundle], { env: { ...own, ...(env ? { VOER_DATA: env } : {}) } });
    },
    finish: () => undefined,
};
