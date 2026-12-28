import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { APP_ICONS } from '../src/shared/app-icons.ts';
import { readSettings } from '../src/main/app/store.ts';
import { setsOf, terminalContrast, themeSet, THEMES, WINDOW_COLORS, type ThemeSet } from '../src/shared/themes.ts';

const css = ['tokens', 'themes'].map((name) => readFileSync(new URL(`../src/renderer/styles/${name}.css`, import.meta.url), 'utf8')).join('\n');
const read = (body: string) => Object.fromEntries([...body.matchAll(/--([\w-]+): ([^;]+);/g)].map(([, name = '', value = '']) => [name, value]));
const shared = Object.assign({}, ...[...css.matchAll(/^:root \{([^}]*)\}/gm)].map(([, body = '']) => read(body))) as Record<string, string>;
const tokensOf = (set: ThemeSet): Record<string, string> => ({ ...shared, ...read(new RegExp(`^\\[data-theme='${set}'\\] \\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? '') });

function light(hex: string): number {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}
const contrast = (a = '', b = '') => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const sets = THEMES.flatMap(setsOf);
const ours = sets.filter((set) => terminalContrast(set) > 1);

test('Looks: every set of colors is complete and the window starts in its color', () => {
    const names = Object.keys(tokensOf('oblivion'));
    for (const set of sets) {
        const tokens = tokensOf(set);
        assert.deepEqual(names.filter((name) => !tokens[name]), [], set);
        assert.equal(tokens.bg, WINDOW_COLORS[set], set);
    }
});

test('Looks: text has at least 4.5:1 on every surface', () => {
    assert.equal(ours.length, 5);
    for (const set of ours) {
        const tokens = tokensOf(set);
        const texts = Object.keys(tokens).filter((name) => /^(fg|fg2|fg3|accent|alert|blue|green|gauge-|code-|project-)/.test(name));
        for (const text of texts) for (const surface of ['bg', 'canvas', 'surface', 'focus', 'sunken']) assert.ok(contrast(tokens[text], tokens[surface]) >= 4.5, `${set}: ${text} auf ${surface}`);
        assert.ok(contrast(tokens['on-accent'], tokens.accent) >= 4.5, `${set}: Button`);
    }
});

const mix = (a = '', b = '', share: number) => `#${[1, 3, 5].map((at) => Math.round(parseInt(a.slice(at, at + 2), 16) * share + parseInt(b.slice(at, at + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;

test('Shapes: folders and notes are readable in every look and with every color of a project', () => {
    const css = readFileSync(new URL('../src/renderer/styles/shapes.css', import.meta.url), 'utf8');
    const tint = Number(/--face: color-mix\(in srgb, var\(--own\) (\d+)%, var\(--surface\)\)/.exec(css)?.[1]) / 100;
    const lit = Number(/--face: color-mix\(in srgb, var\(--own\) (\d+)%, var\(--focus\)\)/.exec(css)?.[1]) / 100;
    for (const set of sets) {
        const tokens = tokensOf(set);
        for (const ink of ['paper-ink', 'paper-soft']) assert.ok(contrast(tokens[ink], tokens.paper) >= 4.5, `${set}: ${ink}`);
        for (const color of [...Object.keys(tokens).filter((name) => name.startsWith('project-')), 'fg3', 'blue'])
            for (const face of [mix(tokens[color], tokens.surface, tint), mix(tokens[color], tokens.focus, lit)]) for (const text of ['fg', 'fg2']) assert.ok(contrast(tokens[text], face) >= 4.5, `${set}: ${text} auf ${color}, ${contrast(tokens[text], face).toFixed(2)}`);
    }
});

test('Sessions: the color of the project lies under the text without making it hard to read', () => {
    const css = readFileSync(new URL('../src/renderer/styles/session-color.css', import.meta.url), 'utf8');
    const share = (pattern: RegExp) => Number(pattern.exec(css)?.[1]) / 100;
    const [face, lit, name] = [share(/--face: color-mix\(in srgb, var\(--mark\) (\d+)%, var\(--surface\)\)/), share(/--face: color-mix\(in srgb, var\(--mark\) (\d+)%, var\(--focus\)\)/), share(/var\(--mark\) (\d+)%, var\(--fg\)\)/)];
    const [pill, word] = [share(/var\(--state\) (\d+)%, var\(--surface\)\)/), share(/var\(--state\) (\d+)%, var\(--fg\)\)/)];
    for (const set of sets) {
        const tokens = tokensOf(set);
        for (const color of [...Object.keys(tokens).filter((entry) => entry.startsWith('project-')), 'fg3'])
            for (const under of [mix(tokens[color], tokens.surface, face), mix(tokens[color], tokens.focus, lit)])
                for (const [what, text] of [['fg', tokens.fg], ['fg2', tokens.fg2], ['name', mix(tokens[color], tokens.fg, name)]] as const) assert.ok(contrast(text, under) >= 4.5, `${set}: ${what} on ${color}, ${contrast(text, under).toFixed(2)}`);
        for (const state of ['accent', 'green', 'alert', 'fg3']) assert.ok(contrast(mix(tokens[state], tokens.fg, word), mix(tokens[state], tokens.surface, pill)) >= 4.5, `${set}: ${state}`);
        assert.ok(contrast(tokens.canvas, tokens.alert) >= 4.5, `${set}: asks`);
    }
});

test('Shapes: in a dark look the paper stays dimmer than its text would be', () => {
    for (const set of sets.filter((entry) => tokensOf(entry).scheme !== 'light')) assert.ok(light(tokensOf(set).paper ?? '') < 0.6, set);
});

test('Looks: the colors of the terminal are readable in the light one without help', () => {
    const tokens = tokensOf('plain-light');
    for (const name of Object.keys(tokens).filter((entry) => entry.startsWith('term-'))) assert.ok(contrast(tokens[name], tokens.bg) >= 4.5, name);
});

test('Looks: “Light and plain” follows macOS, unknown ones become the default', () => {
    assert.deepEqual([themeSet('plain', true), themeSet('plain', false), themeSet('elite', false)], ['plain-dark', 'plain-light', 'elite']);
    assert.deepEqual(['dusk', 'nasa', 'plain-dark', 'gibt-es-nicht', 3].map((theme) => readSettings({ theme }).theme), ['dusk', 'nasa', 'oblivion', 'oblivion', 'oblivion']);
});

test('Fewer colors: every color except accent and warning has a calm substitute, on only by choice', () => {
    const few = readFileSync(new URL('../src/renderer/styles/few-colors.css', import.meta.url), 'utf8');
    const colored = Object.keys(shared).filter((name) => /^(project|mix|gauge)-/.test(name));
    assert.deepEqual([...colored, 'green', 'blue'].filter((name) => !few.includes(`--${name}:`)), []);
    assert.deepEqual([{}, { fewColors: true }, { fewColors: 'ja' }].map((value) => readSettings(value).fewColors), [false, true, false]);
});

test('App icon: each has a drawing and pictures, unknown ones become the mask', () => {
    for (const icon of APP_ICONS) for (const file of [`${icon}.svg`, `${icon}.png`, `${icon}-small.svg`, `${icon}-small.png`]) assert.ok(readFileSync(new URL(`../assets/icons/${file}`, import.meta.url)).length > 1000, file);
    assert.deepEqual([{}, { appIcon: 'beam' }, { appIcon: 'x' }].map((value) => readSettings(value).appIcon), ['mask', 'beam', 'mask']);
});
