import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { resolve } from 'node:path';

const isWindows = process.platform === 'win32';
const root = resolve(import.meta.dirname, '..');
const LIMIT = 25_000;

/** A program of its own with a real PowerShell in it. It ends like the app does, and says in steps how far it has come. */
const program = (end: string, options: string) => `
const pty = require('node-pty');
const begun = Date.now();
const say = (text) => process.stdout.write((Date.now() - begun) + ' ' + text + '\\n');
const shell = pty.spawn(process.env.SystemRoot + '\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe', ['-NoLogo'], { cols: 100, rows: 30, cwd: process.cwd(), ...${options} });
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

function measure(end: string, options = '{ useConptyDll: true }'): Promise<{ took: number; isEnded: boolean; output: string }> {
    return new Promise((done) => {
        const begun = Date.now();
        const child = spawn(process.execPath, ['-e', program(end, options)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += String(data)));
        let isEnded = true;
        const timer = setTimeout(() => {
            isEnded = false;
            child.kill();
        }, LIMIT);
        child.on('exit', () => {
            clearTimeout(timer);
            done({ took: Date.now() - begun, isEnded, output });
        });
    });
}

test('Windows: how a program with an open terminal ends', { skip: !isWindows }, async (context) => {
    const ways = {
        'kill, then leave at once': ['shell.kill(); leave();'],
        'kill, then leave after 3 s': ['shell.kill(); setTimeout(leave, 3000);'],
        'leave without kill': ['leave();'],
        'end the process, then leave': ['process.kill(shell.pid); leave();'],
        'kill and end the process, then leave': ['const { pid } = shell; shell.kill(); try { process.kill(pid); } catch {} leave();'],
        'kill without the dll, then leave after 3 s': ['shell.kill(); setTimeout(leave, 3000);', '{}'],
    } as Record<string, [string, string?]>;
    const results = await Promise.all(Object.entries(ways).map(async ([name, [end, options]]) => ({ name, ...(await measure(end, options)) })));
    for (const { name, took, isEnded, output } of results) context.diagnostic(`${name}: ${isEnded ? `ended after ${took} ms` : 'HANGS'} | ${output.trim().replace(/\s*\n\s*/g, ' | ')}`);
    assert.ok(results.length > 0);
});
