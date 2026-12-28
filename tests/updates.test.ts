import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { UpdateState } from '../src/shared/desk.ts';
import { BEGUN } from '../src/main/app/swap.ts';
import { Downloads, readRelease } from '../src/main/app/downloads.ts';
import { checkApp } from '../src/main/platform/mac/release.ts';
import { updateLabel } from '../src/renderer/settings/update-label.ts';
import { Updates } from '../src/main/app/updates.ts';

let folder = '';
let server: Server;
let origin = '';
/** What the throwaway server answers, per address. */
const answers = new Map<string, { status?: number; body: string | Buffer }>();
const asked: { url: string; headers: Record<string, unknown> }[] = [];

before(async () => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), 'voer-updates-')));
    server = createServer((request, response) => {
        asked.push({ url: request.url ?? '', headers: request.headers });
        const answer = answers.get(request.url ?? '');
        response.writeHead(answer ? (answer.status ?? 200) : 404, { 'content-length': answer ? Buffer.byteLength(answer.body) : 0 }).end(answer?.body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
    server.close();
    rmSync(folder, { recursive: true, force: true });
});

const LATEST = '/repos/Chio-Studios/voer/releases/latest';
const filesOf = (version: string) => `/Chio-Studios/voer/releases/download/v${version}/`;
const answerFor = (version: string, more = {}) => ({ tag_name: `v${version}`, body: '- Neu', html_url: `${origin}/Chio-Studios/voer/releases/tag/v${version}`, assets: [`Voer-${version}-arm64.zip`, 'SHA256SUMS.txt'].map((name) => ({ name, browser_download_url: `${origin}${filesOf(version)}${name}` })), ...more });

function publish(version: string, { sum, more }: { sum?: string; more?: object } = {}): void {
    const place = mkdtempSync(join(folder, 'paket-'));
    mkdirSync(join(place, 'Voer.app/Contents'), { recursive: true });
    writeFileSync(join(place, 'Voer.app/Contents/word'), version);
    const zip = join(place, 'app.zip');
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', join(place, 'Voer.app'), zip]);
    const data = readFileSync(zip);
    const file = `Voer-${version}-arm64.zip`;
    answers.set(LATEST, { body: JSON.stringify(answerFor(version, more)) });
    answers.set(`${filesOf(version)}${file}`, { body: data });
    answers.set(`${filesOf(version)}SHA256SUMS.txt`, { body: `${'0'.repeat(64)}  anderes.dmg\n${sum ?? createHash('sha256').update(data).digest('hex')}  ${file}\n` });
}

const downloads = (version: string, name: string, check: typeof checkApp = async () => undefined) => new Downloads({ version, folder: join(folder, name), github: { api: origin, files: origin }, arch: 'arm64', check });

test('New version: only newer ones, only finished ones, only from our own repo', async () => {
    publish('1.2.0');
    assert.equal((await downloads('1.1.9', 'a').find())?.version, '1.2.0');
    assert.equal(await downloads('1.2.0', 'a').find(), undefined);
    assert.equal(await downloads('1.10.0', 'a').find(), undefined);
    const read = (more: object, arch = 'arm64') => readRelease(answerFor('1.2.0', more), arch, origin);
    assert.ok(read({}));
    for (const more of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.2' }, { tag_name: 'v1.2.0-beta' }, { assets: [] }]) assert.equal(read(more), undefined);
    assert.equal(read({}, 'x64'), undefined);
    const looking = new Downloads({ version: '1.0.0', folder, github: { api: origin, files: origin }, arch: 'x64', isOnlyLooking: true });
    assert.equal((await looking.find())?.version, '1.2.0');
    assert.equal(looking.recall(answerFor('1.2.0', { draft: true })), undefined);
    const foreign = answerFor('1.2.0').assets.map((asset) => ({ ...asset, browser_download_url: asset.browser_download_url.replace('Chio-Studios', 'fremd') }));
    assert.equal(read({ assets: foreign }), undefined);
    assert.equal(read({ html_url: 'https://fremd.example.com/' })?.url, `${origin}/Chio-Studios/voer/releases/latest`);
    // Nothing about this Mac goes along.
    assert.deepEqual([asked[0]?.headers['user-agent'], asked[0]?.headers.authorization, asked[0]?.headers.cookie], ['Voer', undefined, undefined]);
    answers.delete(LATEST);
    await assert.rejects(downloads('1.0.0', 'a').find(), /noch keine Version/);
});

test('Loading: checksum and origin are checked, otherwise nothing is left behind', async () => {
    publish('1.2.0');
    const checked: string[] = [];
    const good = downloads('1.0.0', 'gut', async (app, version) => void checked.push(`${app} ${version}`));
    const release = await good.find();
    assert.ok(release);
    const shares: number[] = [];
    const app = await good.load(release, (share) => shares.push(share), new AbortController().signal);
    assert.deepEqual([readFileSync(join(app, 'Contents/word'), 'utf8'), checked, shares.at(-1)], ['1.2.0', [`${app} 1.2.0`], 1]);

    const refused = downloads('1.0.0', 'falsch', () => Promise.reject(new Error('nicht von uns')));
    await assert.rejects(refused.load(release, () => undefined, new AbortController().signal), /nicht von uns/);
    assert.equal(existsSync(join(folder, 'falsch')), false);
    await assert.rejects(downloads('1.2.0', 'alt').load(release, () => undefined, new AbortController().signal), /nicht nachweislich/);

    publish('1.2.0', { sum: 'a'.repeat(64) });
    await assert.rejects(downloads('1.0.0', 'summe').load(release, () => undefined, new AbortController().signal), /unvollständig/);
    assert.equal(existsSync(join(folder, 'summe')), false);
    const stopped = new AbortController();
    stopped.abort();
    await assert.rejects(downloads('1.0.0', 'halt').load(release, () => undefined, stopped.signal));
});

test('Loading: if writing fails, it ends with an error instead of hanging', async () => {
    publish('3.0.0');
    const place = join(folder, 'gesperrt');
    const loader = downloads('1.0.0', 'gesperrt');
    const found = await loader.find();
    assert.ok(found);
    // A folder is where the file should go.
    const progress = mkdirSync;
    const blocked = { ...found, get file() { progress(join(place, 'Voer-3.0.0-arm64.zip'), { recursive: true }); return 'Voer-3.0.0-arm64.zip'; } };
    await assert.rejects(loader.load(blocked, () => undefined, AbortSignal.timeout(5000)), /EISDIR/);
    assert.equal(existsSync(place), false);
});

test('Origin: an app without our signature is refused', async () => {
    const app = join(folder, 'fremd/Voer.app');
    mkdirSync(join(app, 'Contents/MacOS'), { recursive: true });
    writeFileSync(join(app, 'Contents/MacOS/Voer'), '#!/bin/sh\n', { mode: 0o755 });
    writeFileSync(join(app, 'Contents/Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Voer</string><key>CFBundleIdentifier</key><string>de.chio-studios.voer</string><key>CFBundleShortVersionString</key><string>1.2.0</string></dict></plist>');
    await assert.rejects(checkApp(app, '1.2.0'), /nicht nachweislich/);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', app], { stdio: 'ignore' });
    await assert.rejects(checkApp(app, '1.2.0'), /nicht nachweislich/);
});

test('Course: look, load, ready, and only in the installed app without a source folder', async (context) => {
    publish('1.2.0');
    const states: UpdateState['phase'][] = [];
    const told: string[] = [];
    const make = (source: string, bundle = '/Applications/Voer.app') => new Updates({ app: { bundle, source, commit: '', version: '1.0.0', isDebuggable: false }, role: 'app', version: '1.0.0', data: join(folder, 'daten'), sessions: '', mayAsk: () => true, onChange: ({ phase }) => states.push(phase), onRelease: ({ version }) => told.push(version), downloads: downloads('1.0.0', 'ablauf') });
    const updates = make('');
    await assert.rejects(updates.download());
    await updates.look();
    await updates.look();
    assert.deepEqual([(await updates.read()).release?.version, told], ['1.2.0', ['1.2.0']]);
    await updates.download();
    assert.deepEqual([...new Set(states)], ['idle', 'downloading', 'built']);
    updates.discard();
    assert.equal((await updates.read()).phase, 'idle');

    publish('1.2.0', { sum: 'b'.repeat(64) });
    await updates.download();
    const failed = await updates.read();
    assert.deepEqual([failed.phase, /unvollständig/.test(failed.output)], ['failed', true]);
    const borrowed = make('', '/private/var/folders/x/AppTranslocation/1/d/Voer.app');
    await borrowed.look();
    await assert.rejects(borrowed.download(), /Programme/);

    // Started again a moment later: nobody asks, and the version found before is still there.
    const count = asked.length;
    context.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() });
    const again = make('');
    again.watch();
    context.mock.timers.tick(23 * 3600_000);
    assert.deepEqual([asked.length, (await again.read()).release?.version], [count, '1.2.0']);
    context.mock.timers.tick(2 * 3600_000);
    context.mock.timers.reset();
    for (let round = 0; round < 50 && asked.length === count; round++) await new Promise((done) => setTimeout(done, 20));
    assert.ok(asked.length > count);
    for (const entry of [updates, borrowed, again]) entry.stop();
});

test('Built here: says that GitHub has a newer version, but does not load it, and only asks if it may', async (context) => {
    publish('1.2.0');
    const source = join(folder, 'selbst');
    mkdirSync(source);
    writeFileSync(join(source, 'package.json'), JSON.stringify({ version: '1.1.0' }));
    const told: string[] = [];
    let mayAsk = false;
    const make = (role: 'app' | 'test' = 'app') => new Updates({ app: { bundle: '/Applications/Voer.app', source, commit: '', version: '1.0.0', isDebuggable: false }, role, version: '1.0.0', data: join(folder, 'selbst-daten'), sessions: '', mayAsk: () => mayAsk, onChange: () => undefined, onRelease: ({ version }) => told.push(version), downloads: downloads('1.0.0', 'selbst-neu') });
    const updates = make();
    const count = asked.length;
    context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    updates.watch();
    context.mock.timers.tick(3600_000);
    assert.equal(asked.length, count);
    mayAsk = true;
    context.mock.timers.tick(3600_000);
    context.mock.timers.reset();
    for (let round = 0; round < 100 && told.length === 0; round++) await new Promise((done) => setTimeout(done, 20));
    const { release, sourceVersion, version } = await updates.read();
    assert.deepEqual([told, release?.version, sourceVersion, version], [['1.2.0'], '1.2.0', '1.1.0', '1.0.0']);
    await assert.rejects(updates.download());
    assert.equal((await make().read()).release?.version, '1.2.0');
    await assert.rejects(make('test').look());
    updates.stop();
});

test('Top bar: commits in the source folder, the build and the new version', () => {
    const state = (more: Partial<UpdateState>): UpdateState => ({ role: 'app', version: '1.0.0', source: '/s', place: '/a', sourceVersion: '1.0.0', commits: [], changed: 0, phase: 'idle', output: '', checkedAt: 0, progress: 0, ...more });
    const labels = [{}, { changed: 2 }, { commits: ['a'] }, { commits: ['a', 'b'] }, { commits: ['a'], phase: 'building' }, { commits: ['a'], phase: 'failed' }, { commits: ['a'], phase: 'testing' }, { commits: ['a'], phase: 'waiting' }, { commits: ['a'], role: 'test' }, { phase: 'failed', source: '', release: { version: '2.0.0', notes: '', url: '' } }] as Partial<UpdateState>[];
    assert.deepEqual(labels.map((more) => updateLabel(state(more))), ['', '', '1 neuer Commit', '2 neue Commits', 'Prüft und baut', 'Bau fehlgeschlagen', 'Neue Version', 'Wartet auf Sessions', '', 'Neue Version']);
});

test('Source folder: a new commit is announced without anyone opening the settings', async (context) => {
    const source = join(folder, 'quelle');
    mkdirSync(source);
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: source, encoding: 'utf8' });
    git('init', '-q');
    git('commit', '-qm', 'erster', '--allow-empty');
    const commit = git('rev-parse', 'HEAD').trim();
    const seen: string[][] = [];
    context.mock.timers.enable({ apis: ['setInterval'] });
    const updates = new Updates({ app: { bundle: '/Applications/Voer.app', source, commit, version: '1.0.0', isDebuggable: false }, role: 'app', version: '1.0.0', data: join(folder, 'quelle-daten'), sessions: '', mayAsk: () => false, onChange: ({ commits }) => seen.push(commits) });
    updates.watch();
    git('commit', '-qm', 'zweiter', '--allow-empty');
    context.mock.timers.tick(60_000);
    for (let round = 0; round < 100 && seen.length === 0; round++) await new Promise((done) => setTimeout(done, 20));
    assert.deepEqual(seen, [['zweiter']]);
    updates.stop();
});

test('Applying: a new version that cannot even begin is given up, one that begins is waited for', async () => {
    for (const begins of [false, true]) {
        publish('1.2.0');
        const data = join(folder, `beginn-${begins}`);
        mkdirSync(data);
        const states: UpdateState[] = [];
        const updates = new Updates({ app: { bundle: '/Applications/Voer.app', source: '', commit: '', version: '1.0.0', isDebuggable: false }, role: 'app', version: '1.0.0', data, sessions: '', mayAsk: () => false, onChange: (state) => states.push(state), downloads: downloads('1.0.0', `beginn-paket-${begins}`), beginsWithin: 600 });
        await updates.look();
        await updates.download();
        const program = join(folder, `beginn-paket-${begins}/1.2.0/Voer.app/Contents/MacOS/Voer`);
        mkdirSync(join(program, '..'), { recursive: true });
        writeFileSync(program, `#!/bin/sh\n${begins ? `: > "${join(data, BEGUN)}"\n` : ''}exec sleep 20\n`, { mode: 0o755 });
        updates.apply(true);
        assert.equal(states.at(-1)?.phase, 'waiting');
        await new Promise((done) => setTimeout(done, 1200));
        assert.equal(states.at(-1)?.phase, begins ? 'waiting' : 'built');
        if (!begins) assert.match(states.at(-1)?.output ?? '', /alte Version läuft weiter/);
        updates.cancelApply();
        updates.stop();
    }
});
