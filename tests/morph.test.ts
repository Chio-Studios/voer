import assert from 'node:assert/strict';
import { test } from 'node:test';
import { morph, Pace } from '../src/renderer/map/morph.ts';

/** Just enough of a document for what `morph` uses. */
class Fake {
    parent: Fake | undefined;
    childNodes: Fake[] = [];
    readonly attributes = new Map<string, string>();
    readonly nodeType: number;
    readonly nodeName: string;
    data: string;

    constructor(nodeName: string, data = '') {
        this.nodeName = nodeName;
        this.nodeType = nodeName === '#text' ? 3 : 1;
        this.data = data;
    }

    getAttribute = (name: string) => this.attributes.get(name) ?? null;
    hasAttribute = (name: string) => this.attributes.has(name);
    getAttributeNames = () => [...this.attributes.keys()];
    setAttribute = (name: string, value: string) => void this.attributes.set(name, value);
    removeAttribute = (name: string) => void this.attributes.delete(name);
    get text(): string {
        return this.data + this.childNodes.map((child) => child.text).join('');
    }
    get outline(): unknown[] {
        return [this.nodeName, this.data, [...this.attributes].sort(), this.childNodes.map((child) => child.outline)];
    }
    isEqualNode = (other: Fake) => JSON.stringify(this.outline) === JSON.stringify(other.outline);
    removeChild(child: Fake): void {
        this.childNodes = this.childNodes.filter((entry) => entry !== child);
        child.parent = undefined;
    }
    insertBefore(child: Fake, before: Fake | null): void {
        child.parent?.removeChild(child);
        this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, child);
        child.parent = this;
    }
}

type Part = string | Fake;
function part(name: string, more: Record<string, string> = {}, ...children: Part[]): Fake {
    const element = new Fake(name);
    for (const [key, value] of Object.entries(more)) element.setAttribute(key, value);
    for (const child of children) element.insertBefore(typeof child === 'string' ? new Fake('#text', child) : child, null);
    return element;
}
const chip = (name: string) => part('SPAN', { class: 'gh-tag' }, name);
const card = (title: string, meta: string, chips: string[], width = '10%') => [part('DIV', { class: 'title' }, title), part('DIV', { class: 'meta lod1' }, meta), ...(chips.length ? [part('DIV', { class: 'card-chips' }, ...chips.map(chip))] : []), part('SPAN', { class: 'track' }, part('I', { style: `width: ${width}` }))];
const apply = (parent: Fake, next: Fake[]) => {
    const { changed, counted, added } = morph(parent as unknown as Element, next as unknown as Node[]);
    return { changed: (changed as unknown as Fake[]).map((entry) => entry.text), added: (added as unknown as Fake[]).map((entry) => entry.text), ...(counted.length > 0 ? { counted: counted.map((entry) => entry.getAttribute('data-count')) } : {}) };
};

test('Cards: the same content keeps every element and changes nothing', () => {
    const parent = part('ARTICLE', {}, ...card('Cart', 'shop', ['2 changed', 'build green']));
    const before = [...parent.childNodes, ...(parent.childNodes[2]?.childNodes ?? [])];
    assert.deepEqual(apply(parent, card('Cart', 'shop', ['2 changed', 'build green'])), { changed: [], added: [] });
    assert.deepEqual([...parent.childNodes, ...(parent.childNodes[2]?.childNodes ?? [])].map((node, index) => node === before[index]), before.map(() => true));
});

test('Cards: only the part that is different is touched, and it goes on in the same element', () => {
    const parent = part('ARTICLE', {}, ...card('Cart', 'shop', ['2 changed']));
    const [title, meta, , track] = parent.childNodes;
    const bar = track?.childNodes[0];
    assert.deepEqual(apply(parent, card('Cart', 'app', ['2 changed'], '60%')), { changed: ['app'], added: [] });
    assert.ok(parent.childNodes[0] === title && parent.childNodes[1] === meta && parent.childNodes[3] === track && track?.childNodes[0] === bar);
    assert.deepEqual([meta?.text, bar?.getAttribute('style')], ['app', 'width: 60%']);
});

test('Cards: chips come and go without moving their neighbors, whole rows too', () => {
    const parent = part('ARTICLE', {}, ...card('Cart', 'shop', ['1 approval', 'build green', '2 changed']));
    const chips = parent.childNodes[2];
    const [, green, changed] = chips?.childNodes ?? [];
    assert.deepEqual(apply(parent, card('Cart', 'shop', ['build green', '3 changed', 'new'])), { changed: ['3 changed'], added: ['new'] });
    assert.ok(chips?.childNodes[0] === green && chips?.childNodes[1] === changed);
    assert.deepEqual(apply(parent, card('Cart', 'shop', [])), { changed: [], added: [] });
    assert.deepEqual(parent.childNodes.map((node) => node.getAttribute('class')), ['title', 'meta lod1', 'track']);
    assert.deepEqual(apply(parent, card('Cart', 'shop', ['back'])), { changed: [], added: ['back'] });
    assert.equal(parent.text, 'Cartshopback');
});

test('Cards: a state such as “tight” does not make it another element', () => {
    const parent = part('ARTICLE', {}, part('DIV', { class: 'context lod1' }, '70 %'));
    const [context] = parent.childNodes;
    apply(parent, [part('DIV', { class: 'context lod1 tight' }, '81 %')]);
    assert.ok(parent.childNodes[0] === context);
    assert.equal(context?.getAttribute('class'), 'context lod1 tight');
});

test('Cards: only what changes again right away is restless, a new text and color together are one change', () => {
    const [chip, bar] = [{}, {}];
    const pace = new Pace();
    assert.equal(pace.restless(new Set([chip, chip]), 0).size, 0);
    assert.deepEqual([...pace.restless(new Set([chip, bar]), 900)], [chip]);
    assert.equal(pace.restless(new Set([chip, bar]), 2500).size, 0);
});

test('Cards: a number that is counted keeps what it shows, only its goal changes', () => {
    const number = (value: string) => part('B', { 'data-count': value }, `${value} %`);
    const parent = part('ARTICLE', {}, number('38'));
    const [shown] = parent.childNodes;
    assert.deepEqual(apply(parent, [number('71')]), { changed: [], added: [], counted: ['71'] });
    assert.ok(parent.childNodes[0] === shown);
    assert.equal(shown?.text, '38 %');
});
