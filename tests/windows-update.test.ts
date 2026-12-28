import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { Downloads, readRelease } from '../src/main/app/downloads.ts';
import { finishBeforeQuit } from '../src/main/app/last-quit.ts';
import { isLeaving, noteStaying, quitWish, waitForEnd } from '../src/main/app/quit-request.ts';
import { isSealed, sealText, type Sealed } from '../src/main/app/seal.ts';
import { swap, type SwapPlan } from '../src/main/app/swap.ts';
import type { ReleaseFiles, SwapMachine } from '../src/main/platform/platform.ts';
import { machine, placeBeside, QUIT_NOW, releaseFiles } from '../src/main/platform/windows/release.ts';
import { UPDATE_KEYS } from '../src/shared/update-keys.ts';

let folder = '';
let server: Server;
let origin = '';
const answers = new Map<string, Buffer | string>();
const children: ChildProcess[] = [];

before(async () => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'voer-win-')));
    server = createServer((request, response) => {
        const answer = answers.get(request.url ?? '');
        response.writeHead(answer === undefined ? 404 : 200).end(answer);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
    for (const child of children) child.kill('SIGKILL');
    server.close();
    rmSync(folder, { recursive: true, force: true });
});

const pair = () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    return { open: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'), seal: (content: Sealed) => sign(null, Buffer.from(sealText(content)), privateKey).toString('base64') };
};
const [ours, foreign] = [pair(), pair()];

/** A Windows app as far as this side looks at it. */
function buildApp(path: string, version: string): string {
    mkdirSync(join(path, 'resources/app'), { recursive: true });
    writeFileSync(join(path, 'Voer.exe'), version);
    writeFileSync(join(path, 'resources/app/package.json'), JSON.stringify({ version }));
    return path;
}
const versionIn = (path: string) => readFileSync(join(path, 'Voer.exe'), 'utf8');

test('Seal: only with our key, only for exactly this version and file', () => {
    const content = { version: '1.2.0', file: 'Voer-1.2.0-windows-x64.zip', sha256: 'a'.repeat(64) };
    const seal = ours.seal(content);
    assert.equal(isSealed(content, `${seal}\n`, [ours.open]), true);
    assert.equal(isSealed(content, seal, [foreign.open, ours.open]), true);
    for (const more of [{ version: '1.3.0' }, { file: 'Voer-1.3.0-windows-x64.zip' }, { sha256: 'b'.repeat(64) }]) assert.equal(isSealed({ ...content, ...more }, seal, [ours.open]), false);
    assert.equal(isSealed(content, seal, [foreign.open]), false);
    assert.equal(isSealed(content, seal, []), false);
    for (const text of ['', 'x', `${seal}x`, 'A'.repeat(86) + '==', '<html>404</html>']) assert.equal(isSealed(content, text, [ours.open]), false);
    assert.equal(isSealed(content, seal, ['kein Schlüssel']), false);
    for (const key of UPDATE_KEYS) assert.match(key, /^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/);
});

const REPO = '/Chio-Studios/voer';
/** Unpacks with what the Mac has, the rest is as on Windows. */
const files: ReleaseFiles = { ...releaseFiles, unpack: async (archive, place) => void execFileSync('/usr/bin/ditto', ['-x', '-k', archive, place]) };

function publish(version: string, { seal, inside = version }: { seal?: string | null; inside?: string } = {}): void {
    const place = mkdtempSync(join(folder, 'paket-'));
    const zip = join(place, 'app.zip');
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', buildApp(join(place, 'Voer'), inside), zip]);
    const data = readFileSync(zip);
    const [file, sha256] = [`Voer-${version}-windows-x64.zip`, createHash('sha256').update(data).digest('hex')];
    const at = `${REPO}/releases/download/v${version}/`;
    const names = [file, 'SHA256SUMS.txt', ...(seal === null ? [] : [`${file}.sig`])];
    answers.set(`/repos${REPO}/releases/latest`, JSON.stringify({ tag_name: `v${version}`, html_url: `${origin}${REPO}/releases/tag/v${version}`, assets: names.map((name) => ({ name, browser_download_url: `${origin}${at}${name}` })) }));
    answers.set(at + file, data);
    answers.set(`${at}SHA256SUMS.txt`, `${sha256}  ${file}\n`);
    answers.set(`${at}${file}.sig`, seal ?? ours.seal({ version, file, sha256 }));
}

const downloads = (name: string, keys: readonly string[] = [ours.open], version = '1.0.0') => new Downloads({ version, folder: join(folder, name), github: { api: origin, files: origin }, arch: 'x64', files, keys });
const load = async (loader: Downloads) => {
    const found = await loader.find();
    assert.ok(found);
    return loader.load(found, () => undefined, new AbortController().signal);
};

test('Windows update: loaded only with a valid seal, although the checksum of the page fits every time', async () => {
    publish('1.2.0');
    assert.equal(versionIn(await load(downloads('gut'))), '1.2.0');
    await assert.rejects(load(downloads('ohne-schluessel', [])), /nicht nachweislich/);
    await assert.rejects(load(downloads('fremder-schluessel', [foreign.open])), /nicht nachweislich/);
    publish('1.2.0', { seal: 'kaputt' });
    await assert.rejects(load(downloads('kaputt')), /nicht nachweislich/);
    publish('1.2.0', { seal: 'A'.repeat(200_000) });
    await assert.rejects(load(downloads('riesig')), /unvollständig/);
    // An old seal beside a new file.
    publish('1.3.0', { seal: ours.seal({ version: '1.2.0', file: 'Voer-1.2.0-windows-x64.zip', sha256: 'a'.repeat(64) }) });
    await assert.rejects(load(downloads('alt')), /nicht nachweislich/);
    publish('1.4.0', { inside: '1.1.0' });
    await assert.rejects(load(downloads('innen-alt')), /nicht nachweislich/);
    for (const name of ['ohne-schluessel', 'fremder-schluessel', 'kaputt', 'riesig', 'alt', 'innen-alt']) assert.equal(existsSync(join(folder, name)), false, name);
});

test('Windows update: a release without a seal or only for the Mac is none', async () => {
    publish('1.2.0', { seal: null });
    assert.equal(await downloads('siegel-fehlt').find(), undefined);
    const mac = { tag_name: 'v1.2.0', assets: ['Voer-1.2.0-arm64.zip', 'SHA256SUMS.txt'].map((name) => ({ name, browser_download_url: `${origin}${REPO}/releases/download/v1.2.0/${name}` })) };
    assert.equal(readRelease(mac, 'x64', origin, releaseFiles), undefined);
    assert.ok(readRelease(mac, 'arm64', origin));
});

test('Windows update: one app takes the place of the other, or nothing changes', async () => {
    const [from, target] = [buildApp(join(folder, 'platz/neu'), '2'), buildApp(join(folder, 'platz/app'), '1')];
    writeFileSync(join(target, 'nur-alt.dll'), '');
    await placeBeside(from, target);
    assert.deepEqual([versionIn(target), existsSync(join(target, 'nur-alt.dll')), existsSync(`${target}.voer-update-old`), existsSync(`${target}.voer-update-new`)], ['2', false, false, false]);
    // Whatever else is beside it belongs to the person.
    mkdirSync(`${target}.old`);
    await placeBeside(from, target);
    assert.ok(existsSync(`${target}.old`));
    await assert.rejects(placeBeside(join(folder, 'platz/fehlt'), target, 1));
    assert.equal(versionIn(target), '2');
});

/** The real rules for Windows, with processes of this Mac. */
function pretend(): SwapMachine & { asked: string[]; launch: (bundle: string) => number } {
    const running = new Map<number, string>();
    const asked: string[] = [];
    const launch = (bundle: string) => {
        const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
        children.push(child);
        running.set(child.pid ?? 0, bundle);
        child.on('exit', () => running.delete(child.pid ?? 0));
        return child.pid ?? 0;
    };
    return {
        ...machine,
        asked,
        launch,
        list: () => [...running].map(([pid, bundle]) => ({ pid, parent: process.pid, program: bundle })),
        isFrom: (program, bundle) => program === bundle,
        quit: (pid, bundle) => {
            asked.push(bundle);
            process.kill(pid, 'SIGKILL');
        },
        // The broken one keeps running with an error window and never says that it is up.
        start: (bundle) => void launch(bundle),
        finish: (target, version) => void asked.push(`${dirname(target)} ${version}`),
    };
}

for (const [name, next, ends] of [['works', '2.0.0', true], ['goes back if the new one does not start', 'kaputt', false]] as const) {
    test(`Windows update: the swap ${name}`, async () => {
        const place = join(folder, `tausch-${next}`);
        const [target, data] = [buildApp(join(place, 'Programs/Voer/app'), '1.0.0'), join(place, 'data')];
        mkdirSync(data, { recursive: true });
        writeFileSync(join(place, 'Programs/Voer/unins000.exe'), '');
        writeFileSync(join(data, 'terminals.json'), JSON.stringify([{ id: 'a', running: true }]));
        const system = pretend();
        Object.assign(system, { isUp: () => versionIn(target) !== 'kaputt' });
        const plan: SwapPlan = { pid: system.launch(target), target, next: buildApp(join(place, 'new/Voer'), next), data, sessions: join(place, 'none'), env: '', isNow: true, release: { version: '2.0.0', notes: '', url: '' } };
        const steps = { start: system.start, sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, Math.min(ms, 60))), verify: () => undefined };
        assert.equal(await swap(plan, steps, system), ends);
        assert.equal(versionIn(target), ends ? '2.0.0' : '1.0.0');
        assert.deepEqual(system.asked, ends ? [target, `${dirname(target)} 2.0.0`] : [target]);
        assert.ok(existsSync(join(dirname(target), 'unins000.exe')));
        assert.deepEqual(JSON.parse(readFileSync(join(data, 'switch/outcome.json'), 'utf8')).isDone, ends);
        assert.deepEqual(JSON.parse(readFileSync(join(data, 'resume.json'), 'utf8')).terminals, ['a']);
    });
}

function stage(name: string) {
    const place = join(folder, name);
    const [target, data] = [buildApp(join(place, 'app'), '1.0.0'), join(place, 'data')];
    mkdirSync(data, { recursive: true });
    const system = pretend();
    const starts: string[] = [];
    Object.assign(system, { isUp: () => versionIn(target) !== 'kaputt' });
    const plan = (next: string): SwapPlan => ({ pid: system.launch(target), target, next: buildApp(join(place, 'new/Voer'), next), data, sessions: join(place, 'none'), env: '', isNow: true });
    const steps = { start: (bundle: string) => (starts.push(versionIn(bundle)), system.start(bundle, '')), sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, Math.min(ms, 20))), verify: () => undefined };
    const read = (file: string) => readFileSync(join(data, file), 'utf8');
    return { target, system, starts, plan, steps, read };
}

test('Windows update: a full disk is noticed before the old app is quit', async () => {
    const { target, system, starts, plan, steps, read } = stage('voll');
    const full = { ...system, keep: () => { throw new Error('ENOSPC'); } };
    assert.equal(await swap(plan('2.0.0'), steps, full), false);
    assert.deepEqual([system.asked, starts, versionIn(target)], [[], [], '1.0.0']);
    assert.match(read('switch/switch.log'), /ENOSPC, nothing changed/);
});

test('Windows update: if the list of programs fails once, it goes on; if it fails for good, an app runs anyway', async () => {
    const once = stage('einmal');
    let calls = 0;
    const list = () => {
        if (++calls % 3 === 0) throw new Error('PowerShell does not answer');
        return once.system.list();
    };
    assert.equal(await swap(once.plan('2.0.0'), once.steps, { ...once.system, list }), true);

    for (const next of ['2.0.0', 'kaputt']) {
        const gone = stage(`immer-${next}`);
        const broken = () => {
            if (gone.system.asked.length > 0) throw new Error('PowerShell does not answer');
            return gone.system.list();
        };
        assert.equal(await swap(gone.plan(next), gone.steps, { ...gone.system, list: broken }), false);
        assert.deepEqual([versionIn(gone.target), gone.starts], ['1.0.0', ['1.0.0']]);
        assert.equal(JSON.parse(gone.read('switch/outcome.json')).isDone, false);
    }
});

test('Windows update: if the list fails while the broken version runs, the old one still comes back', async () => {
    const { target, system, starts, plan, steps } = stage('spaet');
    const list = () => {
        if (starts.length > 0) throw new Error('PowerShell does not answer');
        return system.list();
    };
    assert.equal(await swap(plan('kaputt'), steps, { ...system, list }), false);
    assert.deepEqual([versionIn(target), starts], ['1.0.0', ['kaputt', '1.0.0']]);
});

test('Quitting on request: the setup waits for the end and learns if the app stays', async () => {
    assert.deepEqual([['Voer.exe', '--quit'], ['Voer.exe', QUIT_NOW], ['Voer.exe', '--quit-later']].map(quitWish), ['--quit', QUIT_NOW, undefined]);
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    children.push(child);
    const data = join(folder, 'laeuft');
    mkdirSync(data);
    assert.equal(await waitForEnd(data), false);
    writeFileSync(join(data, 'running.json'), JSON.stringify({ pid: child.pid }));
    assert.equal(await waitForEnd(data, async () => undefined), false);
    const kept = waitForEnd(data);
    noteStaying(data);
    assert.equal(await kept, false);
    const ended = waitForEnd(data);
    child.kill('SIGKILL');
    assert.equal(await ended, true);
});

/** Electron as far as quitting goes: while `will-quit` is being told, another quit is ignored. */
function pretendElectron() {
    const listeners: ((event: { preventDefault: () => void }) => void)[] = [];
    const electron = {
        hasEnded: false,
        isQuitting: false,
        on: (_event: 'will-quit', listener: (typeof listeners)[number]) => void listeners.push(listener),
        quit: () => {
            if (electron.isQuitting || electron.hasEnded) return;
            electron.isQuitting = true;
            let isHeld = false;
            for (const listener of listeners) listener({ preventDefault: () => (isHeld = true) });
            // The promises of a listener run before Electron goes on, so its state changes only after them.
            queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => {
                electron.isQuitting = false;
                electron.hasEnded = !isHeld;
            })))));
        },
    };
    return electron;
}

test('Quitting: the app ends after cleaning up, however fast that is', async () => {
    const works = { atOnce: async () => undefined, slow: () => new Promise<void>((done) => setTimeout(done, 30)), broken: () => Promise.reject(new Error('kaputt')) };
    for (const [name, work] of Object.entries(works)) {
        const electron = pretendElectron();
        let rounds = 0;
        finishBeforeQuit(electron, () => (rounds++, work()));
        electron.quit();
        electron.quit();
        await new Promise((done) => setTimeout(done, 80));
        assert.deepEqual([electron.hasEnded, rounds], [true, 1], name);
    }
    // In the same turn it would be ignored, that is how the app stayed open on Windows.
    const stuck = pretendElectron();
    finishBeforeQuit(stuck, works.atOnce, (act) => act());
    stuck.quit();
    await new Promise((done) => setTimeout(done, 80));
    assert.equal(stuck.hasEnded, false);
});

test('Quitting on request: whoever is on the way out is waited for, a foreign process with the same number is not', async () => {
    const data = join(folder, 'geht-gerade');
    mkdirSync(data);
    writeFileSync(join(data, 'running.json'), JSON.stringify({ pid: process.pid }));
    const list = (program: string) => () => [{ pid: process.pid, parent: 1, program }];
    assert.equal(await isLeaving(data, 'C:\\x\\Voer.exe', list('c:\\X\\voer.exe')), true);
    assert.equal(await isLeaving(data, 'C:\\x\\Voer.exe', list('C:\\game.exe')), false);
    assert.equal(await isLeaving(data, 'C:\\x\\Voer.exe', () => { throw new Error('no answer'); }), false);
    writeFileSync(join(data, 'running.json'), JSON.stringify({ pid: 0 }));
    assert.equal(await isLeaving(data, 'x', list('x')), false);
});
