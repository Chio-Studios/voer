import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSettings } from '../src/main/app/store.ts';
import { parseBlocks } from '../src/renderer/lib/markdown-blocks.ts';
import { formatText, type TextFormat } from '../src/renderer/widgets/text-format.ts';
import { MOST_CONFIG, MOST_TEXT, readBlocks } from '../src/shared/widgets.ts';

/** `[` and `]` mark the selection, `|` the cursor. */
function press(marked: string, format: TextFormat): string {
    const text = marked.replace(/[[\]|]/g, '');
    const start = marked.search(/[[|]/);
    const end = marked.includes(']') ? marked.indexOf(']') - 1 : start;
    const { from, to, insert, selection } = formatText(text, start, end, format);
    const next = text.slice(0, from) + insert + text.slice(to);
    const [a, b] = selection;
    return a === b ? `${next.slice(0, a)}|${next.slice(a)}` : `${next.slice(0, a)}[${next.slice(a, b)}]${next.slice(b)}`;
}

test('Text: sizes change the line of the cursor, a second click makes it normal', () => {
    assert.equal(press('eins\nzw|ei\ndrei', 'big'), 'eins\n# zwei|\ndrei');
    assert.equal(press('# zwei|', 'middle'), '## zwei|');
    assert.equal(press('- zwei|', 'small'), '### zwei|');
    assert.equal(press('# zwei|', 'big'), 'zwei|');
    assert.equal(press('|', 'big'), '# |');
});

test('Text: several lines at once, empty ones stay empty, the line behind the selection too', () => {
    assert.equal(press('[eins\n\nzwei\n]drei', 'list'), '[- eins\n\n- zwei]\ndrei');
    assert.equal(press('[- eins\nzwei]', 'list'), '[- eins\n- zwei]');
    assert.equal(press('[- eins\n- zwei]', 'list'), '[eins\nzwei]');
});

test('Text: bold for words, without a selection for the line, and back', () => {
    assert.equal(press('ein [Wort] hier', 'bold'), 'ein **[Wort]** hier');
    assert.equal(press('ein **[Wort]** hier', 'bold'), 'ein [Wort] hier');
    assert.equal(press('ein[ Wort ]hier', 'bold'), 'ein **[Wort]** hier');
    assert.equal(press('# Tit|el', 'bold'), '# **Titel**|');
    assert.equal(press('# **Tit|el**', 'bold'), '# Titel|');
    assert.equal(press('[- a\n- b]', 'bold'), '[- **a**\n- **b**]');
});

test('Text: size and then bold, with the line still selected, and back', () => {
    assert.equal(press('[# Titel]', 'bold'), '# **[Titel]**');
    assert.equal(press('# **[Titel]**', 'bold'), '# [Titel]');
    assert.equal(press('[- Milch]', 'bold'), '- **[Milch]**');
    assert.equal(press('[# **Titel**]', 'bold'), '# [Titel]');
});

test('Text: bold where something is bold or slanted already', () => {
    assert.equal(press('Ein **Wort** hi|er', 'bold'), '**Ein Wort hier**|');
    assert.equal(press('**Ein Wort hier**|', 'bold'), 'Ein Wort hier|');
    assert.equal(press('**Ein [Wort] hier**', 'bold'), '[Ein Wort hier]');
    assert.equal(press('[Ein **Wo]rt** hier', 'bold'), '[**Ein Wort hier**]');
    assert.equal(press('*x*|', 'bold'), '***x***|');
    assert.equal(press('***x***|', 'bold'), '*x*|');
});

test('Text: an empty first line', () => {
    assert.equal(press('|\nabc', 'big'), '# |\nabc');
});

test('Own text: lines, boxes and breaks, and nothing at the top gets lost', () => {
    const blocks = parseBlocks('---\noben\n---\n# Groß\neins\nzwei\n- [ ] offen\n- [x] fertig\n- Punkt', true);
    assert.deepEqual(blocks.map(({ kind }) => kind), ['rule', 'text', 'rule', 'heading', 'text', 'list']);
    assert.deepEqual(blocks[4], { kind: 'text', text: 'eins\nzwei' });
    const list = blocks[5];
    assert.deepEqual(list?.kind === 'list' && list.items.map(({ text, isDone }) => [text, isDone]), [['offen', false], ['fertig', true], ['Punkt', undefined]]);
    assert.deepEqual(parseBlocks('---\ntitle: x\n---\n- [ ] offen').map((block) => block.kind === 'list' && block.items[0]?.text), ['[ ] offen']);
});

test('Own text: boxes one level deeper', () => {
    const [list] = parseBlocks('- a\n  - [ ] b\n  - [x] c', true);
    assert.deepEqual(list?.kind === 'list' && list.items[0]?.children, ['☐ b', '☑ c']);
});

test('Text: older ones stay plain, long ones are kept', () => {
    const old = { id: 'a', type: 'text', label: '# kein Titel' };
    assert.deepEqual(readBlocks([old, { ...old, isMarkdown: true }]), [old, { ...old, isMarkdown: true }]);
    const config = { blocks: [{ ...old, label: 'ä\n'.repeat(MOST_TEXT / 2) }] };
    assert.ok(JSON.stringify(config).length < MOST_CONFIG);
    assert.deepEqual(readSettings({ widgets: [{ id: 'w', kind: 'custom', title: '', config }] }).widgets[0]?.config, config);
});
