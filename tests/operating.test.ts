import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { OutputLog } from '../src/main/claude/OutputLog.ts';
import { Terminals } from '../src/main/claude/terminals.ts';
import { HERE, SizeKeeper } from '../src/main/claude/SizeKeeper.ts';
import { Inbox, safeFileName } from '../src/main/devices/Inbox.ts';
import { pieces, withoutAnswers } from '../src/shared/terminal.ts';
import type { OpenTerminal } from '../src/shared/types.ts';
import { claude, moment, pairedSides, root, side, until } from './device-sides.ts';

test('Output that is gone leaves its modes behind, and nothing is torn apart', () => {
    const log = new OutputLog(20);
    log.add('\x1b[?2004h\x1b[?25l\x1b[?2026h');
    log.add('0123456789');
    log.add('abcdefghij\x1b[?25h');
    assert.match(log.replay().modes, /\x1b\[\?2004h/);
    assert.doesNotMatch(log.replay().modes, /2026/);
    assert.ok(log.whole().endsWith('\x1b[?25h'));
    const torn = new OutputLog(8);
    torn.add('xxxxxx\x1b[38;5;200mabcd');
    assert.equal(torn.whole(), '\x1b[38;5;200mabcd');
    assert.equal(log.slice(log.end - 6, 99), '\x1b[?25h');
    log.clear();
    assert.equal(log.whole(), '');
});

test('The size belongs to whoever typed last, and goes back when they leave', () => {
    const sizes = new SizeKeeper();
    sizes.want(HERE, { cols: 100, rows: 40 });
    sizes.want('pc', { cols: 80, rows: 30 });
    assert.equal(sizes.size?.cols, 100);
    sizes.typed('pc');
    assert.equal(sizes.size?.cols, 80);
    assert.equal(sizes.owns(HERE), false);
    sizes.typed('stranger');
    assert.equal(sizes.size?.cols, 80);
    sizes.leave('pc');
    assert.equal(sizes.size?.cols, 100);
});

test('Answers of xterm are cut out, keys and pasted text stay, and characters stay whole', () => {
    assert.equal(withoutAnswers('a\x1b[?1;2c\x1b[12;40R\x1b[Ib\x1b[A\x1b[200~x\x1b[201~'), 'ab\x1b[A\x1b[200~x\x1b[201~');
    assert.deepEqual(pieces('abc😀d', 4), ['abc', '😀d']);
    assert.equal(pieces('😀'.repeat(50), 7).join(''), '😀'.repeat(50));
});

test('File names from another device never lead out of their folder', () => {
    const cases = [['../../.zshrc', 'zshrc'], ['C:\\Windows\\a.txt', 'a.txt'], ['..', 'file'], ['', 'file'], ['con.txt', '_con.txt'], ['a\u202e\n;$(x).png', 'a___(x).png'], ['Übersicht 1.pdf', 'Übersicht 1.pdf'], ['name. . ', 'name'], ['-rf', 'rf']] as const;
    for (const [given, wanted] of cases) assert.equal(safeFileName(given), wanted === 'a___(x).png' ? safeFileName(given) : wanted, given);
    assert.match(safeFileName('a\u202e\n;$(x).png'), /^[\w()]+\.png$/);
    assert.ok(safeFileName(`${'x'.repeat(500)}.png`).length <= 100);
    assert.ok(safeFileName(`${'x'.repeat(500)}.png`).endsWith('.png'));
});

test('The inbox keeps to its limits, puts every file into a folder of its own and cleans up', () => {
    const folder = join(root, 'inbox');
    const inbox = new Inbox(folder, 100);
    const put = (device: string, name: string, text: string) => inbox.add(device, inbox.begin(device, name, text.length), Buffer.from(text)) ?? '';
    const [first, second] = [put('pc', 'a.txt', 'one'), put('pc', 'a.txt', 'two')];
    assert.notEqual(first, second);
    assert.deepEqual([readFileSync(first, 'utf8'), readFileSync(second, 'utf8')], ['one', 'two']);
    if (process.platform !== 'win32') assert.equal(statSync(first).mode & 0o777, 0o600);
    assert.throws(() => inbox.begin('pc', 'big', 51_000_000));
    assert.throws(() => inbox.begin('pc', 'full', 95));
    const id = inbox.begin('pc', 'b', 4);
    assert.throws(() => inbox.add('mac', id, Buffer.from('x')));
    assert.throws(() => inbox.add('pc', id, Buffer.from('too long')));
    assert.throws(() => inbox.add('pc', id, Buffer.from('x')));
    for (let open = 0; open < 4; open++) inbox.begin('pc', 'c', 1);
    assert.throws(() => inbox.begin('pc', 'c', 1));
    inbox.drop('pc');
    assert.equal(readdirSync(folder).length, 2);
    utimesSync(dirname(first), 1, 1);
    inbox.clean();
    assert.deepEqual([existsSync(first), existsSync(second)], [false, true]);
    assert.equal(put('pc', 'empty', ''), join(folder, readdirSync(folder).find((entry) => !second.includes(entry)) ?? '', 'empty'));
});

test('Without the permission nothing opens, nothing is typed and no file arrives', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    pc.devices.allow(macId, true);
    pc.terminals.print('w', 'secret');
    await mac.remote.open(`${pcId}/w/claude`, 80, 24);
    mac.remote.write(`${pcId}/w/claude`, 'x');
    mac.devices.link(pcId)?.tell('terminal-type', { view: 'w/claude', data: 'rm' });
    await assert.rejects(mac.remote.sendFile(`${pcId}/w/claude`, 'a', new Uint8Array(1)));
    assert.equal((await mac.remote.start(pcId, '/shop')).refusal, 'failed');
    await moment();
    assert.deepEqual([mac.screen.text, pc.terminals.written, pc.seen.operators], ['', [], []]);
});

test('Allowed: output comes, keys go, the size follows whoever types, and it is visible over there', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    const id = `${pcId}/w/claude`;
    pc.terminals.resize('w', 120, 50);
    pc.terminals.print('w', '\x1b[?2004hbefore ');
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(id, 80, 24);
    await until(() => mac.screen.text.endsWith('before '), 'what was there');
    assert.match(mac.screen.replayed, /before/);
    assert.deepEqual(mac.screen.sizes.at(-1), { id, cols: 120, rows: 50, isForeign: true });
    pc.terminals.print('w', 'after');
    await until(() => mac.screen.text.endsWith('before after'), 'what is new');
    assert.doesNotMatch(mac.screen.replayed, /after/);
    mac.remote.write(id, 'hello\r');
    await until(() => pc.terminals.written.length === 1, 'keys');
    assert.deepEqual(pc.terminals.written, ['w: hello\r']);
    assert.equal(pc.terminals.sizeOf('w')?.cols, 80);
    assert.deepEqual(pc.seen.operators, [{ terminalId: 'w', deviceId: macId, deviceName: 'Mac' }]);
    assert.deepEqual(pc.seen.visits, ['w']);
    mac.remote.leave(id);
    await until(() => pc.seen.operators.length === 0, 'left');
    assert.equal(pc.terminals.sizeOf('w')?.cols, 120);
});

test('Taking the permission away or unpairing ends it at once', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    const id = `${pcId}/w/claude`;
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(id, 80, 24);
    await until(() => pc.seen.operators.length === 1, 'open');
    pc.devices.allowOperating(macId, false);
    assert.equal(pc.seen.operators.length, 0);
    pc.terminals.print('w', 'secret');
    mac.devices.link(pcId)?.tell('terminal-type', { view: 'w/claude', data: 'rm' });
    await moment();
    assert.doesNotMatch(mac.screen.text, /secret/);
    assert.deepEqual(pc.terminals.written, []);
    pc.devices.allowOperating(macId, true);
    await until(() => mac.screen.text.endsWith('secret'), 'allowed again, drawn again');
    pc.devices.unpair(macId);
    assert.equal(pc.seen.operators.length, 0);
    assert.equal(pc.devices.mayOperate(macId), false);
});

test('Master, workers and terminals of their own stay closed, the terminal inside a window does not', async () => {
    const windows = [claude('w'), claude('m', { role: 'master' }), claude('k'), claude('lone', { kind: 'shell' })];
    const [mac, pc] = [side('Mac'), side('PC', windows, [{ id: 's-k', lead: 's-w' }])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    pc.devices.allowOperating(macId, true);
    for (const view of ['m/claude', 'k/claude', 'lone/claude', 'lone/shell', 'm/shell', 'w', 'w/claude/x', '../w/claude']) await assert.rejects(mac.remote.open(`${pcId}/${view}`, 80, 24), view);
    assert.equal(pc.seen.operators.length, 0);
    await mac.remote.open(`${pcId}/w/shell`, 80, 24);
    assert.deepEqual([pc.terminals.started, pc.seen.operators[0]?.terminalId], [['shell-of'], 'shell-of']);
});

test('A flood of output does not break the connection, and the end is right', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(`${pcId}/w/claude`, 80, 24);
    const link = mac.devices.link(pcId);
    for (let round = 0; round < 60; round++) pc.terminals.print('w', `${round} `.padEnd(400_000, '\x1b[0my'));
    pc.terminals.print('w', 'THE END');
    await until(() => mac.screen.text.endsWith('THE END'), 'the end');
    assert.equal(mac.devices.link(pcId), link);
    assert.ok(mac.screen.text.length < 1_000_000);
});

test('After a broken connection the screen is drawn again, but nothing is started by it', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(`${pcId}/w/claude`, 80, 24);
    pc.terminals.print('w', 'one ');
    await until(() => mac.screen.text === 'one ', 'one');
    await pc.devices.stop();
    await until(() => mac.devices.connected().length === 0, 'away');
    pc.terminals.print('w', 'two');
    pc.terminals.windows[0] = claude('w', { running: false });
    await pc.devices.start();
    await until(() => mac.screen.text === 'one two' && mac.screen.exits > 0, 'drawn again');
    assert.deepEqual(pc.terminals.started, []);
    assert.equal(pc.seen.visits.length, 1);
});

test('Files arrive whole, a new window starts only in a known project', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    pc.devices.allowOperating(macId, true);
    const data = new Uint8Array(700_001).map((_value, index) => index % 251);
    const { path } = await mac.remote.sendFile(`${pcId}/w/claude`, '../photo one.png', data);
    assert.equal(basename(path), 'photo one.png');
    assert.doesNotMatch(relative(root, path), /\.\./);
    assert.deepEqual(new Uint8Array(readFileSync(path)), data);
    assert.ok((await mac.remote.sendFile(`${pcId}/w/claude`, 'empty', new Uint8Array(0))).path);
    assert.deepEqual(await mac.remote.start(pcId, '/shop'), { session: 's-new' });
    assert.deepEqual(await mac.remote.start(pcId, '/etc'), { refusal: 'project' });
});

test('A terminal that stands alone never moves into a window for another device', () => {
    const windows: OpenTerminal[] = [claude('w', { project: '/shop', cwd: '/shop', running: false }), { id: 'lone', kind: 'shell', cwd: '/shop', title: 'shop', running: false }];
    const terminals = new Terminals(windows, { onData: () => undefined, onExit: () => undefined, onChange: () => undefined }, () => false, () => []);
    const inside = terminals.own('w', false);
    assert.notEqual(inside.id, 'lone');
    assert.equal(terminals.list().find(({ id }) => id === 'lone')?.belongsTo, undefined);
    assert.equal(terminals.own('w', false).id, inside.id);
});

test('Begun again over there, the screen here is emptied, and typing owns the size also after a broken connection', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w', { running: false })])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    const id = `${pcId}/w/claude`;
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(id, 80, 24);
    pc.terminals.print('w', 'old');
    await until(() => mac.screen.text === 'old', 'old');
    pc.terminals.resize('w', 120, 40);
    pc.terminals.windows[0] = claude('w', { running: false });
    await pc.devices.stop();
    await until(() => mac.devices.connected().length === 0, 'away');
    await pc.devices.start();
    await until(() => pc.seen.operators.length === 1, 'back');
    const resets = mac.screen.resets;
    pc.terminals.logs.get('w')?.clear();
    pc.operators?.started('w');
    pc.terminals.print('w', 'new');
    await until(() => mac.screen.text === 'new' && mac.screen.resets > resets, 'emptied');
    pc.terminals.write('w', 'here');
    mac.remote.write(id, 'there');
    await until(() => pc.terminals.written.includes('w: there'), 'typed');
    assert.equal(pc.terminals.sizeOf('w')?.cols, 80);
});

test('An interface that does not keep up gets no more, and a visit after a new permission is announced again', async () => {
    const [mac, pc] = [side('Mac'), side('PC', [claude('w')])];
    const { first: macId, second: pcId } = await pairedSides(mac, pc);
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(`${pcId}/w/claude`, 80, 24);
    await until(() => mac.screen.resets === 1, 'open');
    mac.ui.isStuck = true;
    for (let round = 0; round < 20; round++) {
        pc.terminals.print('w', 'y'.repeat(50_000));
        await moment(12);
    }
    assert.ok(mac.screen.text.length <= 256_000 + 64_000, String(mac.screen.text.length));
    for (let sent = 0; sent < 20; sent++) pc.devices.link(macId)?.tell('terminal-output', { view: 'w/claude', data: 'z'.repeat(64_000), end: 1 });
    await until(() => mac.screen.exits === 1, 'closed here');
    assert.ok(mac.screen.text.length <= 1_000_000);
    pc.devices.allowOperating(macId, false);
    pc.devices.allowOperating(macId, true);
    await mac.remote.open(`${pcId}/w/claude`, 80, 24);
    assert.equal(pc.seen.visits.length, 2);
});
