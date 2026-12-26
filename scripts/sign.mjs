/*
 * Signs the app from the inside out with the hardened runtime. `codesign --deep` would give every part the rights of the app.
 */
import { execFileSync } from 'node:child_process';
import { closeSync, lstatSync, mkdtempSync, openSync, readdirSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const JIT = 'com.apple.security.cs.allow-jit';
/** Chrome compiles JavaScript while running. */
const FOR_HELPERS = [JIT];
/**
 * Camera for the hand control. What Claude and the shells start counts for macOS as this app: Claude Code listens for dictation,
 * and `osascript` controls other programs. macOS still asks the person every time something is used for the first time.
 */
const FOR_APP = [JIT, 'com.apple.security.device.camera', 'com.apple.security.device.audio-input', 'com.apple.security.automation.apple-events'];

const PREFERRED = ['Developer ID Application', 'Apple Development'];

/** With a certificate of your own macOS recognizes the app after an update. Without one it asks again for keychain and camera. */
export function findIdentity(wanted = process.env.VOER_SIGN_IDENTITY) {
    if (wanted) return wanted;
    const known = execFileSync('/usr/bin/security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' });
    for (const kind of PREFERRED) {
        const found = new RegExp(`^\\s*\\d+\\) ([0-9A-F]{40}) "${kind}: `, 'm').exec(known)?.[1];
        if (found) return found;
    }
    return '-';
}

const PROGRAM = new Set([0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);

function isProgram(path) {
    const file = openSync(path, 'r');
    try {
        const start = Buffer.alloc(4);
        return readSync(file, start, 0, 4, 0) === 4 && PROGRAM.has(start.readUInt32BE(0));
    } finally {
        closeSync(file);
    }
}

/** Programs, libraries and bundles inside, the innermost first. */
function partsOf(folder) {
    return readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        const info = lstatSync(path);
        if (info.isSymbolicLink()) return [];
        if (info.isDirectory()) return [...partsOf(path), ...(/\.(app|framework)$/.test(name) ? [path] : [])];
        return info.isFile() && isProgram(path) ? [path] : [];
    });
}

export function signApp(app, { identity = findIdentity(), isTimed = false } = {}) {
    const folder = mkdtempSync(join(tmpdir(), 'voer-sign-'));
    const rights = (name, keys) => {
        const path = join(folder, `${name}.plist`);
        writeFileSync(path, `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>${keys.map((key) => `<key>${key}</key><true/>`).join('')}</dict></plist>\n`);
        return ['--entitlements', path];
    };
    const [forHelpers, forApp] = [rights('helper', FOR_HELPERS), rights('app', FOR_APP)];
    const sign = (path, more = []) => execFileSync('/usr/bin/codesign', ['--force', '--options', 'runtime', isTimed ? '--timestamp' : '--timestamp=none', ...more, '--sign', identity, path], { stdio: ['ignore', 'ignore', 'pipe'] });
    try {
        for (const part of partsOf(join(app, 'Contents'))) sign(part, part.endsWith('.app') ? forHelpers : []);
        sign(app, forApp);
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
    execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    return identity;
}
