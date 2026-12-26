import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { readSettings as readWidgetSettings } from '../src/main/app/store.ts';
import { Commands } from '../src/main/widgets/commands.ts';
import { evdinaAddress, readProduct } from '../src/main/widgets/evdina.ts';
import { parseNote, readNotes } from '../src/main/widgets/knowledge.ts';
import { padName, Pads } from '../src/main/widgets/pads.ts';
import { findPictures } from '../src/main/widgets/pictures.ts';
import { pick } from '../src/main/widgets/remote.ts';
import { readKuma, readStatus } from '../src/main/widgets/status-page.ts';
import { readForecast } from '../src/main/widgets/weather.ts';
import { WidgetSources } from '../src/main/widgets/widget-sources.ts';
import type { CommandRun, WidgetEntry } from '../src/shared/widgets.ts';

let folder = '';
before(() => (folder = mkdtempSync(join(tmpdir(), 'workspace-test-'))));
after(() => rmSync(folder, { recursive: true, force: true }));


test('Notes: title, links, hidden folders', () => {
    const root = join(folder, 'wissen');
    mkdirSync(join(root, 'a'), { recursive: true });
    mkdirSync(join(root, 'private'));
    writeFileSync(join(root, 'a/eins.md'), '---\nname: eins\n---\n# Die Eins\nSiehe [[zwei]] und [z](../a/zwei.md).');
    writeFileSync(join(root, 'a/zwei.md'), 'ohne Titel');
    writeFileSync(join(root, 'private/geheim.md'), '# Geheim');
    const notes = readNotes([root], ['private']);
    assert.deepEqual(notes.map((note) => note.title).sort(), ['Die Eins', 'zwei']);
    assert.deepEqual(notes.find((note) => note.title === 'Die Eins')?.links, [join(root, 'a/zwei.md')]);
    assert.equal(parseNote('---\nname: nur-name\n---\ntext').title, 'nur-name');
});

test('Notepads: files per project, changes by others are not lost', () => {
    assert.equal(padName('blog-world Web'), 'blog-world-web');
    assert.equal(padName('../../etc/passwd'), 'etc-passwd');
    assert.equal(padName(''), 'general');
    const pads = new Pads(join(folder, 'notepads'));
    assert.deepEqual(pads.list(), []);
    assert.equal(pads.save('laden', '# Idee', ''), '# Idee');
    assert.equal(pads.save('laden', '# Idee zwei', '# Idee'), '# Idee zwei');
    writeFileSync(pads.pathOf('laden'), 'von Claude');
    assert.equal(pads.save('laden', 'von mir', '# Idee zwei'), 'von mir\n\n---\n\nvon Claude');
    assert.deepEqual(pads.list().map(({ name }) => name), ['laden']);
});

test('Widgets in the settings: unknown and duplicate ones are dropped, without any there are the first ones', () => {
    const { widgets } = readWidgetSettings({ widgets: [{ id: 'a', kind: 'clock', title: 'Uhr', config: { zone: '' } }, { id: 'a', kind: 'music' }, { id: 'b', kind: 'böse' }, { id: '../x', kind: 'clock' }, { id: 'c', kind: 'status', config: 7 }] });
    assert.deepEqual(widgets.map(({ id, kind }) => `${id}:${kind}`), ['a:clock', 'c:status']);
    assert.deepEqual(widgets[1]?.config, {});
    assert.ok(readWidgetSettings({}).widgets.some(({ kind }) => kind === 'docker'));
    assert.deepEqual(readWidgetSettings({ widgets: [] }).widgets, []);
});

test('Uptime Kuma: services, outage and availability', () => {
    const beat = (status: number) => ({ status, time: '2026-12-23 10:00:00', ping: status ? 32 : null });
    const page = readKuma({ config: { title: 'Status' }, incident: { title: 'Störung' }, publicGroupList: [{ monitorList: [{ id: 1, name: 'API' }, { id: 2, name: 'Web' }] }] }, { heartbeatList: { 1: [beat(1), beat(0)], 2: [beat(1)] }, uptimeList: { '1_24': 0.95 } });
    assert.deepEqual([page.title, page.incident], ['Status', 'Störung']);
    assert.deepEqual(page.monitors.map(({ name, health, ping, uptime }) => [name, health, ping, uptime]), [['API', 'down', undefined, 0.95], ['Web', 'up', 32, undefined]]);
});

test('Weather and Evdina: only what is needed, broken parts don’t matter', () => {
    const weather = readForecast('Berlin', { current: { temperature_2m: 3.4, weather_code: 61, is_day: 0 }, daily: { time: ['2026-12-23'], weather_code: [61], temperature_2m_min: [1], temperature_2m_max: [5], precipitation_probability_max: [80] } });
    assert.deepEqual([weather.temperature, weather.isDay, weather.days[0]?.high, weather.days[0]?.rain], [3.4, false, 5, 80]);
    assert.deepEqual(readForecast('X', null).days, []);
    const now = Date.parse('2026-12-23T00:00:00Z');
    const product = readProduct('Laden', { errors: [{ title: 'neu', count: 3, lastSeenAt: '2026-12-22T00:00:00Z' }, { title: 'alt', lastSeenAt: '2026-11-01T00:00:00Z' }], tickets: null, feedback: [{ title: 'a', moderation: 'pending' }, { title: 'b', moderation: 'approved' }] }, now);
    assert.deepEqual([product.errors.map(({ title }) => title), product.tickets.length, product.feedback.map(({ title }) => title)], [['neu'], 0, ['a']]);
    assert.throws(() => evdinaAddress('http://evdina.beispiel.de'), /https/);
    assert.equal(evdinaAddress('work.beispiel.de/start'), 'https://work.beispiel.de');
});

test('Custom widgets: values from an API, keys only for their server', async () => {
    const seen: string[] = [];
    const server = createHttp((request, response) => {
        seen.push(`${request.url} ${request.headers.authorization ?? '-'}`);
        if (request.url === '/weiter') return void response.writeHead(302, { location: '/zahlen' }).end();
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ daten: { summe: 42, liste: [{ name: 'eins' }, { name: 'zwei' }] } }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const url = `${origin}/zahlen`;
    const blocks = [{ id: 'v', type: 'value', url, path: 'daten.summe' }, { id: 'n', type: 'value', url, path: 'daten.liste' }, { id: 'l', type: 'list', url, path: 'daten.liste', field: 'name' }, { id: 'x', type: 'bar', url, path: 'gibt.es.nicht' }, { id: 'r', type: 'value', url: `${origin}/weiter`, path: 'daten.summe' }, { id: 'c', type: 'command', command: 'echo hallo', project: '/fremd' }];
    const widgets: WidgetEntry[] = [{ id: 'w', kind: 'custom', title: '', config: { blocks } }];
    const saved = new Map<string, { origin: string; value: string }>();
    const sources = new WidgetSources(() => widgets, { get: async (key, from) => (saved.get(key)?.origin === from ? (saved.get(key)?.value ?? '') : ''), set: async (key, from, value) => void saved.set(key, { origin: from, value }) });
    try {
        await sources.saveBlockSecret('w', 'l', 'geheim');
        saved.set('w/v', { origin: 'https://anderer.de', value: 'falsch' });
        saved.set('w/r', { origin, value: 'geheim' });
        const results = await sources.blocks('w');
        const of = (id: string) => results.find((result) => result.id === id);
        assert.deepEqual([of('v')?.value, of('n')?.value, of('l')?.rows], [42, 2, ['eins', 'zwei']]);
        assert.match(of('x')?.error ?? '', /kein Wert/);
        assert.match(of('r')?.error ?? '', /302/);
        assert.equal(seen.some((line) => line.includes('falsch')), false);
        assert.ok(seen.includes('/zahlen Bearer geheim') && seen.includes('/zahlen -'));
        assert.equal(sources.command('w', 'c', ['/p']).cwd, homedir());
        assert.throws(() => sources.command('w', 'v', []), /Befehl/);
        const status = await readStatus(url);
        assert.deepEqual([status.monitors[0]?.health, status.monitors[0]?.beats.length], ['up', 1]);
    } finally {
        server.close();
    }
    assert.equal(pick({ a: [{ b: 1 }] }, 'a[0].b'), 1);
    assert.equal(pick({}, 'constructor.name'), undefined);
});

test('Commands: output, failure and stopping including the child process', async (context) => {
    // The startup files of whoever runs this must not decide how long it takes.
    const before = { SHELL: process.env.SHELL, ZDOTDIR: process.env.ZDOTDIR };
    Object.assign(process.env, { SHELL: '/bin/zsh', ZDOTDIR: mkdtempSync(join(tmpdir(), 'voer-shell-')) });
    context.after(() => {
        rmSync(process.env.ZDOTDIR ?? '', { recursive: true, force: true });
        for (const [name, value] of Object.entries(before)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    });
    let runs: CommandRun[] = [];
    const commands = new Commands((next) => (runs = next));
    const until = async (key: string, state: string) => {
        for (let round = 0; round < 300; round++) {
            const run = runs.find((entry) => entry.key === key);
            if (run?.state === state) return run;
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error(`${key} did not become ${state}`);
    };
    commands.start('ok', 'echo fertig', tmpdir());
    commands.start('rot', 'echo kaputt >&2; exit 3', tmpdir());
    commands.start('lang', 'sleep 60; echo nie', tmpdir());
    assert.throws(() => commands.start('lang', 'true', tmpdir()), /läuft schon/);
    assert.equal((await until('ok', 'ok')).output.trim(), 'fertig');
    assert.match((await until('rot', 'failed')).output, /kaputt/);
    commands.stop('lang');
    assert.doesNotMatch((await until('lang', 'stopped')).output, /nie/);
});

test('Pictures: from folders and single ones, without anything else', () => {
    const place = join(folder, 'bilder');
    mkdirSync(place, { recursive: true });
    for (const name of ['b10.jpg', 'b2.HEIC', 'notiz.txt', '.versteckt.png']) writeFileSync(join(place, name), '');
    const found = findPictures([place, join(place, 'notiz.txt'), '/gibt/es/nicht.png']);
    assert.deepEqual(found.map((path) => path.split('/').at(-1)), ['b2.HEIC', 'b10.jpg']);
});
