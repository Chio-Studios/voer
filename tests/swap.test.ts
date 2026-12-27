import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { bringForward } from '../src/main/app/front.ts';
import { endLeftovers } from '../src/main/app/leftovers.ts';
import { hasOwnGroup, pickLeftovers, sameGroup } from '../src/main/platform/mac/leftovers.ts';
import { readOutcome, readPlan, stopApp, swap, SWAP_ARGUMENT, type SwapPlan, type SwapSteps } from '../src/main/app/swap.ts';
import { parseProcesses } from '../src/main/platform/mac/processes.ts';

let folder = '';
const started: ChildProcess[] = [];
before(() => (folder = realpathSync(mkdtempSync(join(tmpdir(), 'voer-swap-')))));
after(() => {
    for (const child of started) child.kill('SIGKILL');
    rmSync(folder, { recursive: true, force: true });
});

/** An app is a folder with a word in it. It runs as Node under the path of the app, that is how the swap finds it. */
function buildApp(path: string, word: string): string {
    mkdirSync(join(path, 'Contents/MacOS'), { recursive: true });
    writeFileSync(join(path, 'Contents/word'), word);
    return path;
}
const wordIn = (path: string) => readFileSync(join(path, 'Contents/word'), 'utf8');

function launch(bundle: string): number {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { argv0: `${bundle}/Contents/MacOS/Voer`, stdio: 'ignore' });
    started.push(child);
    return child.pid ?? 0;
}

function scene(name: string, nextWord: string) {
    const place = join(folder, name);
    const data = join(place, 'daten');
    const sessions = join(place, 'sessions');
    for (const path of [data, sessions]) mkdirSync(path, { recursive: true });
    const target = buildApp(join(place, 'Applications/Voer.app'), 'alt');
    const next = buildApp(join(place, 'neu/Voer.app'), nextWord);
    writeFileSync(join(data, 'settings.json'), '"vorher"');
    writeFileSync(join(data, 'terminals.json'), JSON.stringify([{ id: 'a', running: true }, { id: 'b', running: false }, { id: 'c', running: true }]));
    const plan: SwapPlan = { pid: launch(target), target, next, data, sessions, env: '' };
    const starts: string[] = [];
    const steps: SwapSteps = {
        start: (bundle) => {
            starts.push(wordIn(bundle));
            writeFileSync(join(data, 'settings.json'), '"danach"');
            if (wordIn(bundle) !== 'kaputt') launch(bundle);
        },
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 80))),
        verify: () => undefined,
    };
    return { plan, steps, starts, log: () => readFileSync(join(data, 'switch/switch.log'), 'utf8') };
}

test('Swap: new app in the old place, running windows carry on, the old one stays as a backup', async () => {
    const { plan, steps, starts } = scene('gut', 'neu');
    assert.equal(await swap(plan, steps), true);
    assert.deepEqual([wordIn(plan.target), starts, wordIn(join(plan.data, 'switch/before.noindex/Voer.app'))], ['neu', ['neu'], 'alt']);
    const resume = JSON.parse(readFileSync(join(plan.data, 'resume.json'), 'utf8')) as { terminals: string[] };
    assert.deepEqual(resume.terminals, ['a', 'c']);
    assert.equal(existsSync(`${plan.target}.new`), false);
    assert.deepEqual([readOutcome(plan.data), readOutcome(plan.data)], [{ isDone: true }, undefined]);
});

test('Swap: if the new one does not start, the old one comes back with its settings', async () => {
    const { plan, steps, starts, log } = scene('kaputt', 'kaputt');
    const release = { version: '2.0.0', notes: '- Neu', url: 'https://x' };
    assert.equal(await swap({ ...plan, release, isNow: true }, steps), false);
    assert.deepEqual(readOutcome(plan.data), { isDone: false, release });
    assert.deepEqual([wordIn(plan.target), starts], ['alt', ['kaputt', 'alt']]);
    assert.match(log(), /does not start[\s\S]+old app restored/);
});

test('Swap: a refused version, a foreign process and a foreign name change nothing', async () => {
    const refused = scene('abgelehnt', 'neu');
    assert.equal(await swap(refused.plan, { ...refused.steps, verify: () => { throw new Error('falsche Signatur'); } }), false);
    assert.match(refused.log(), /falsche Signatur, nothing changed/);
    const foreign = scene('fremd', 'neu');
    assert.equal(await swap({ ...foreign.plan, pid: process.pid }, foreign.steps), false);
    const other = scene('name', 'neu');
    assert.equal(await swap({ ...other.plan, target: buildApp(join(folder, 'name/Andere.app'), 'x') }, other.steps), false);
    for (const { plan, starts } of [refused, foreign, other]) assert.deepEqual([wordIn(plan.target), starts], ['alt', []]);
});

test('Swap: waits for working sessions of this app, not for others', async () => {
    const { plan, steps } = scene('wartet', 'neu');
    // The parent of the app is this test, so a child of the app is needed that works.
    const app = spawn(process.execPath, ['-e', 'const c = require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]); console.log(c.pid); setTimeout(() => {}, 60000)'], { argv0: `${plan.target}/Contents/MacOS/Voer`, stdio: ['ignore', 'pipe', 'ignore'] });
    started.push(app);
    const worker = Number(await new Promise((resolve) => app.stdout?.once('data', (text) => resolve(String(text).trim()))));
    writeFileSync(join(plan.sessions, `${worker}.json`), JSON.stringify({ status: 'busy' }));
    writeFileSync(join(plan.sessions, `${process.pid}.json`), JSON.stringify({ status: 'busy' }));
    let rounds = 0;
    const sleep = async (ms: number) => {
        if (++rounds === 3) writeFileSync(join(plan.sessions, `${worker}.json`), JSON.stringify({ status: 'idle' }));
        await steps.sleep(ms);
    };
    assert.equal(await swap({ ...plan, pid: app.pid ?? 0 }, { ...steps, sleep }), true);
    assert.ok(rounds >= 3 + 5);
    process.kill(worker, 'SIGKILL');
});

test('Swap: the order is in a file, without it the app starts normally', () => {
    const { plan } = scene('auftrag', 'neu');
    const path = join(folder, 'plan.json');
    Object.assign(plan, { isNow: true, release: { version: '2.0.0', notes: '', url: '' } });
    writeFileSync(path, JSON.stringify(plan));
    assert.deepEqual(readPlan(['Voer', `${SWAP_ARGUMENT}${path}`]), plan);
    assert.equal(readPlan(['Voer', '--mute-audio']), undefined);
    writeFileSync(path, '{}');
    assert.throws(() => readPlan([`${SWAP_ARGUMENT}${path}`]));
});

test('Opening a second time: the existing window comes to the front, also minimized or hidden', () => {
    const steps: string[] = [];
    const window = (isMinimized: boolean) => ({ isMinimized: () => isMinimized, restore: () => steps.push('restore'), show: () => steps.push('show'), focus: () => steps.push('focus') });
    bringForward(window(true), () => steps.push('app'));
    assert.deepEqual(steps.splice(0), ['restore', 'show', 'app', 'focus']);
    bringForward(window(false), () => steps.push('app'));
    assert.deepEqual(steps.splice(0), ['show', 'app', 'focus']);
    bringForward(undefined, () => steps.push('app'));
    assert.deepEqual(steps, []);
});

test('Quitting: finds what the app started, also when detached, but no other apps', () => {
    const contents = '/Applications/Voer.app/Contents/';
    const processes = parseProcesses([
        `  100     1 01:00 ${contents}MacOS/Voer`,
        `  101   100 01:00 ${contents}Frameworks/Voer Helper.app/Contents/MacOS/Voer Helper --type=gpu`,
        '  102   100 01:00 claude --resume x',
        '  103   102 01:00 node server.js',
        '  104     1 01:00 op daemon',
        '  105     1 01:00 op daemon',
        '  106     1 01:00 /System/Library/Frameworks/Metal.framework/XPCServices/MTLCompilerService.xpc/Contents/MacOS/MTLCompilerService',
        '  107   100 01:00 /data/updates/Voer.app/Contents/MacOS/Voer --swap=/data/switch/plan.json',
        '  108   107 01:00 /bin/cp -R a b',
    ].join('\n'));
    const group = sameGroup('100 AAA\n101 AAA\n102 AAA\n104 AAA\n105 BBB\n106 AAA\n107 AAA\n108 AAA\n109 -', 100);
    assert.deepEqual(group, [100, 101, 102, 104, 106, 107, 108]);
    assert.deepEqual(sameGroup('100 -\n109 -', 100), []);
    assert.deepEqual(pickLeftovers(processes, group, { pid: 100, contents }), [102, 104, 103]);
    assert.deepEqual(pickLeftovers(processes, [], { pid: 100, contents }), [102, 103]);
    const services = '100\t0\tapplication.de.chio-studios.voer.1\n102\t0\tcom.example';
    assert.deepEqual([hasOwnGroup(services, 100), hasOwnGroup(services, 102), hasOwnGroup(services, 10)], [true, false, false]);
});

test('Quitting: installed apps stay with all they started, tools and browsers without a window do not', () => {
    const contents = `${homedir()}/Applications/Voer.app/Contents/`;
    const chrome = '/Applications/Google Chrome.app/Contents';
    const processes = parseProcesses([
        `  100     1 01:00 ${contents}MacOS/Voer`,
        '  101   100 01:00 /bin/zsh -l',
        '  102   101 01:00 /Applications/WebStorm.app/Contents/MacOS/webstorm .',
        '  103   102 01:00 /bin/zsh -i',
        '  104   103 01:00 node server.js',
        `  105     1 01:00 ${chrome}/MacOS/Google Chrome`,
        `  106     1 01:00 ${chrome}/Frameworks/Google Chrome Framework.framework/Helpers/chrome_crashpad_handler`,
        `  107   101 01:00 ${homedir()}/Applications/JetBrains Toolbox/Rider.app/Contents/MacOS/rider`,
        '  108   101 01:00 /Applications/Xcode.app/Contents/Developer/usr/bin/git fsmonitor--daemon',
        '  109   101 01:00 /Applications/Chromium.app/Contents/MacOS/Chromium --headless --remote-debugging-port=0',
        '  110   109 01:00 /Applications/Chromium.app/Contents/Frameworks/Chromium Helper.app/Contents/MacOS/Chromium Helper --type=renderer',
        '  111   101 01:00 /data/project/release/Test.app/Contents/MacOS/Test',
        '  112   101 01:00 node /Applications/Other.app/Contents/MacOS/other',
    ].join('\n'));
    assert.deepEqual(pickLeftovers(processes, [...processes.keys()], { pid: 100, contents }), [101, 108, 109, 110, 111, 112]);
});

test('Quitting: started from the terminal of another app, it still ends what is its own', () => {
    const contents = '/data/project/release/Voer.app/Contents/';
    const processes = parseProcesses(['   50     1 01:00 /Applications/iTerm.app/Contents/MacOS/iTerm2', '   51    50 01:00 /bin/zsh', `  100    51 01:00 ${contents}MacOS/Voer`, '  101   100 01:00 node server.js'].join('\n'));
    assert.deepEqual(pickLeftovers(processes, [], { pid: 100, contents }), [101]);
});

test('Quitting: does not end before the time to clean up is over, and the swap waits longer than that', async () => {
    let clock = 0;
    let endedAt = 0;
    const alive = new Set([1]);
    await endLeftovers({ look: async () => [...alive], kill: (_pid, signal) => void (signal === 'SIGKILL' && alive.delete(1) && (endedAt = clock)), sleep: async (ms) => void (clock += ms), now: () => clock });
    assert.ok(endedAt >= 20_000);

    const { plan, steps } = scene('geduld', 'neu');
    let waited = 0;
    const kill = process.kill;
    process.kill = () => true;
    try {
        assert.equal(await stopApp(plan.pid, plan.target, { ...steps, sleep: async (ms) => void (waited += ms) }), false);
    } finally {
        process.kill = kill;
    }
    assert.ok(waited > endedAt * 2);
});

test('Quitting: asks first, forces after a while and gives up in the end', async () => {
    const play = async (stubborn: number[], immortal: number[] = []) => {
        const alive = new Set([1, 2, ...stubborn, ...immortal]);
        const signals: string[] = [];
        let clock = 0;
        const left = await endLeftovers({
            look: async () => [...alive],
            kill: (pid, signal) => {
                signals.push(`${pid} ${signal}`);
                if (!immortal.includes(pid) && (signal === 'SIGKILL' || !stubborn.includes(pid))) alive.delete(pid);
            },
            sleep: async (ms) => void (clock += ms),
            now: () => clock,
        });
        return { left, signals, clock };
    };
    assert.deepEqual(await play([]), { left: [], signals: ['1 SIGTERM', '2 SIGTERM'], clock: 200 });
    const forced = await play([3]);
    assert.deepEqual([forced.left, forced.signals], [[], ['1 SIGTERM', '2 SIGTERM', '3 SIGTERM', '3 SIGKILL']]);
    const never = await play([], [4]);
    assert.deepEqual(never.left, [4]);
    assert.ok(never.clock < 22_000);
});
