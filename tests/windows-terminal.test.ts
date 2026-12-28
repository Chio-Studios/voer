import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { resolve } from 'node:path';

const isWindows = process.platform === 'win32';
const root = resolve(import.meta.dirname, '..');
const LIMIT = 25_000;

/** A program of its own with a real PowerShell in it. It ends like the app does, and says in steps how far it has come. */
const program = (end: string) => `
const pty = require('node-pty');
const begun = Date.now();
const say = (text) => process.stdout.write((Date.now() - begun) + ' ' + text + '\\n');
const shell = pty.spawn(process.env.SystemRoot + '\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe', ['-NoLogo'], { cols: 100, rows: 30, cwd: process.cwd(), useConptyDll: true });
let seen = '';
let isAsked = false;
shell.onExit(() => say('onExit'));
shell.onData((data) => {
    seen += data;
    if (isAsked || !seen.includes('PS ')) return;
    isAsked = true;
    say('prompt, pid ' + shell.pid);
    setTimeout(() => { ${end} }, 500);
});
const alive = () => { try { process.kill(shell.pid, 0); return true; } catch { return false; } };
const leave = () => { say('leaving, shell alive ' + alive()); process.exit(0); };
`;

function measure(end: string): Promise<{ isEnded: boolean; output: string }> {
    return new Promise((done) => {
        const child = spawn(process.execPath, ['-e', program(end)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += String(data)));
        let isEnded = true;
        const timer = setTimeout(() => {
            isEnded = false;
            child.kill();
        }, LIMIT);
        child.on('exit', () => {
            clearTimeout(timer);
            done({ isEnded, output });
        });
    });
}

test('Windows: a program ends although a terminal is open, and takes the shell along', { skip: !isWindows }, async () => {
    const ways = { 'kill, then leave at once': 'shell.kill(); leave();', 'kill, then leave later': 'shell.kill(); setTimeout(leave, 1000);', 'leave without kill': 'leave();' };
    await Promise.all(Object.entries(ways).map(async ([name, end]) => {
        const { isEnded, output } = await measure(end);
        assert.ok(isEnded, `${name}: ${output}`);
        assert.match(output, /leaving/, name);
        if (name !== 'leave without kill') assert.match(output, /shell alive false/, name);
    }));
});
