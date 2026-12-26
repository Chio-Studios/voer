import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relayPromptIn, relayRequest, Relays } from '../src/main/claude/relay.ts';
import { isTyping } from '../src/main/claude/terminals.ts';
import { builtInRelay, type Relay } from '../src/shared/relay.ts';
import type { BackgroundShell, ChatMessage, OpenTerminal, SessionSummary } from '../src/shared/types.ts';

const block = (text: string) => `Notiz steht.\n\n\`\`\`\`follow-up-prompt\n${text}\n\`\`\`\``;
const session = (more: Partial<SessionSummary> = {}): SessionSummary => ({ id: 'alt', title: 'Warenkorb', cwd: '/p', repos: [], startedAt: 0, updatedAt: 0, toolCount: 0, messageCount: 4, mix: [0, 0, 0, 0, 0], topTools: [], usage: {}, lastText: '', lastStep: '', state: 'ready', external: false, ...more });

function stage({ isAuto = false } = {}) {
    const world = { sessions: [session()], terminal: { id: 't', kind: 'claude', cwd: '/p', title: '', sessionId: 'alt', running: true } as OpenTerminal, shells: [] as BackgroundShell[], messages: [] as ChatMessage[], isReady: true, touchedAt: 0, sent: [] as string[], relays: [] as Relay[] };
    const relays = new Relays({
        sessions: () => world.sessions,
        terminals: () => [world.terminal],
        shells: () => world.shells,
        messages: async () => world.messages,
        isReady: () => world.isReady,
        touchedAt: () => world.touchedAt,
        send: (_id, text) => (world.sent.push(text), true),
        settings: () => ({ relayText: '', relayAuto: isAuto }),
        publish: (list) => (world.relays = list),
    });
    const answer = (text: string, at = 2000) => {
        world.sessions = [session()];
        world.messages = [{ at, from: 'claude', text }];
    };
    return { world, relays, answer };
}

test('Handoff: first the prompt, then /clear, then the prompt in the fresh session', async () => {
    const { world, relays, answer } = stage();
    relays.start('t', 1000);
    assert.match(world.sent[0] ?? '', /follow-up-prompt/);
    assert.throws(() => relays.start('t', 1000), /schon eine/);
    world.sessions = [session({ state: 'busy' })];
    await relays.tick(1500);
    assert.throws(() => relays.go('t', 'zu früh', true), /nicht mehr/);
    answer(block('Lies die Notiz.\n```sh\nls\n```'));
    await relays.tick(3000);
    assert.deepEqual(world.relays, [{ terminalId: 't', stage: 'review', prompt: 'Lies die Notiz.\n```sh\nls\n```', note: '' }]);
    relays.go('t', 'Geändert', false, 4000);
    assert.equal(world.sent[1], '/clear');
    assert.throws(() => relays.cancel('t'));
    await relays.tick(5000);
    assert.equal(world.sent.length, 2);
    world.terminal = { ...world.terminal, sessionId: 'neu' };
    await relays.tick(6000);
    assert.equal(world.sent.length, 2);
    await relays.tick(7300);
    assert.deepEqual(world.sent.slice(2), ['Geändert']);
    assert.deepEqual(world.relays, []);
});

test('Handoff: never clears without a follow-up prompt', async () => {
    const { world, relays, answer } = stage({ isAuto: true });
    relays.start('t', 1000);
    world.sessions = [session({ state: 'asks' })];
    await relays.tick(2000);
    assert.match(world.relays[0]?.note ?? '', /fragt dich/);
    answer('Soll ich pushen?');
    await relays.tick(3000);
    assert.equal(world.relays[0]?.stage, 'writing');
    await relays.tick(10_000);
    assert.equal(world.relays[0]?.stage, 'failed');
    assert.equal(world.sent.length, 1);
    relays.start('t', 11_000);
    await relays.tick(42_000);
    assert.match(world.relays[0]?.note ?? '', /nicht angefangen/);
});

test('Handoff: running workers and commands only after confirming', async () => {
    const { world, relays, answer } = stage({ isAuto: true });
    relays.start('t', 1000);
    answer(block('Weiter'));
    world.sessions = [session(), session({ id: 'w', lead: 'alt', state: 'busy' })];
    world.shells = [{ pid: 1, sessionId: 'alt', label: '', command: '', startedAt: 0, ports: [], output: '' }];
    await relays.tick(3000);
    assert.equal(world.relays[0]?.stage, 'review');
    assert.throws(() => relays.go('t', 'Weiter', false), /1 Worker und 1 Hintergrund-Befehl/);
    relays.go('t', 'Weiter', true);
    assert.equal(world.sent.at(-1), '/clear');
});

test('Handoff without asking: continues by itself unless someone has typed', async () => {
    const quiet = stage({ isAuto: true });
    quiet.relays.start('t', 1000);
    quiet.answer(block('Weiter'));
    await quiet.relays.tick(3000);
    assert.equal(quiet.world.sent.at(-1), '/clear');
    await quiet.relays.tick(60_000);
    assert.equal(quiet.world.relays[0]?.stage, 'failed');
    assert.equal(quiet.world.relays[0]?.prompt, 'Weiter');
    const typed = stage({ isAuto: true });
    typed.relays.start('t', 1000);
    typed.world.touchedAt = 1500;
    typed.answer(block('Weiter'));
    await typed.relays.tick(3000);
    assert.equal(typed.world.relays[0]?.stage, 'review');
    assert.match(typed.world.relays[0]?.note ?? '', /getippt/);
});

test('Handoff: old prompts don’t count, the person’s own text keeps the mark', () => {
    assert.equal(relayPromptIn([{ at: 1, from: 'claude', text: block('alt') }], 2), '');
    assert.equal(relayPromptIn([{ at: 3, from: 'user', text: block('von mir') }], 2), '');
    assert.equal(relayPromptIn([{ at: 3, from: 'claude', text: '```\nanderer\n```' }], 2), '');
    assert.ok(relayRequest('').startsWith(builtInRelay()));
    assert.match(relayRequest('Nur das Nötigste.'), /^Nur das Nötigste\.[\s\S]+follow-up-prompt/);
});

test('Focus, mouse and answers of the terminal are not typing', () => {
    for (const report of ['\x1b[I', '\x1b[O', '\x1b[<0;12;4M', '\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[12;40R', '\x1b]11;rgb:0303/0505/0808\x1b\\']) assert.equal(isTyping(report), false, JSON.stringify(report));
    for (const typed of ['a', '\x7f', '\x1b[A', '\x1b[200~Text\x1b[201~']) assert.equal(isTyping(typed), true, JSON.stringify(typed));
});
