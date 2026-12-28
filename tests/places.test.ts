Object.assign(globalThis, { localStorage: { getItem: () => null, setItem: () => undefined } });

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MapNode } from '../src/renderer/map/graph.ts';
import { areasFor, arrange, sessionGrid, worldSize, type Rect } from '../src/renderer/map/layouts.ts';
import { getOptions, type MapOptions } from '../src/renderer/map/options.ts';
import { NO_PLACES, passOn, PlaceBook, readPlaces, seated, type Places, type Seat } from '../src/renderer/map/places.ts';
import type { SessionState } from '../src/shared/types.ts';

const MINUTE = 60_000;
type Stand = Record<string, SessionState | 'missing'>;

/** Sessions by name with their state. The later in the alphabet, the later begun. */
function seats(stand: Stand, more: Record<string, Partial<Seat>> = {}): Seat[] {
    return Object.entries(stand).flatMap(([id, state]) => (state === 'missing' ? [] : [{ id, state, isOpen: state !== 'ended', startedAt: id.charCodeAt(id.length - 1), updatedAt: 0, ...more[id] }]));
}
const nodesOf = (list: Seat[]) => list.map(({ id, state, isOpen }) => ({ id, state, isOpen }));
const shown = (list: Seat[], places: Places) => {
    const { open, ended } = seated(nodesOf(list), places);
    return `${open.map(({ id }) => id).join('')}|${ended.map(({ id }) => id).join('')}`;
};

test('Places: activity and states change nothing, only a question comes to the front and goes back', () => {
    const book = new PlaceBook(NO_PLACES);
    const at = (stand: Stand, now: number) => {
        const list = seats(stand);
        // Whoever has done something last is first in the list, as it comes from the transcripts.
        return shown(list.toReversed(), book.update(list, true, now));
    };
    assert.equal(at({ a: 'busy', b: 'ready', c: 'paused', d: 'busy' }, 0), 'abcd|');
    assert.equal(at({ a: 'ready', b: 'busy', c: 'done', d: 'paused' }, 1), 'abcd|');
    assert.equal(at({ a: 'ready', b: 'busy', c: 'asks', d: 'paused' }, 2), 'cabd|');
    assert.equal(at({ a: 'asks', b: 'busy', c: 'asks', d: 'paused' }, 3), 'cabd|');
    assert.equal(at({ a: 'asks', b: 'busy', c: 'busy', d: 'asks' }, 4), 'adbc|');
    assert.equal(at({ a: 'busy', b: 'busy', c: 'busy', d: 'busy' }, 5), 'abcd|');
});

test('Places: new ones go to the end, ended ones down, and opened again they start at the end', () => {
    const book = new PlaceBook(NO_PLACES);
    const at = (stand: Stand, now: number) => {
        const list = seats(stand);
        return shown(list, book.update(list, true, now));
    };
    assert.equal(at({ b: 'busy', c: 'busy' }, 0), 'bc|');
    assert.equal(at({ a: 'busy', b: 'busy', c: 'busy' }, 1), 'bca|');
    assert.equal(at({ a: 'busy', b: 'ended', c: 'busy' }, 2), 'ca|b');
    // So short that it was only a restart of Claude in it.
    assert.equal(at({ a: 'busy', b: 'ready', c: 'busy' }, 3000), 'bca|');
    assert.equal(at({ a: 'busy', b: 'ended', c: 'busy' }, 4000), 'ca|b');
    assert.equal(at({ a: 'busy', b: 'ended', c: 'busy' }, 9100), 'ca|b');
    assert.equal(at({ a: 'busy', b: 'busy', c: 'busy' }, 9200), 'cab|');
});

test('Places: a restart keeps them, also while not everything has been read in', () => {
    const before = new PlaceBook(NO_PLACES);
    before.update(seats({ c: 'busy' }), true, 0);
    before.update(seats({ c: 'busy', a: 'asks', b: 'busy' }), true, 1);
    const book = new PlaceBook(readPlaces(JSON.stringify(before.places)));
    assert.deepEqual(book.places, { order: ['c', 'a', 'b'], waiting: ['a'] });
    book.update([], false, 10);
    book.update(seats({ b: 'ended', x: 'busy' }), false, 20 * MINUTE);
    const list = seats({ a: 'paused', b: 'paused', c: 'paused' });
    assert.equal(shown(list, book.update(list, true, 21 * MINUTE)), 'cab|');
    for (const text of [null, 'x', '3', 'null', '{"order":[1,"a","a"],"waiting":{}}']) assert.ok(readPlaces(text).order.length <= 1, String(text));
});

test('Places: after /clear the window goes on in the same place, under its new id', () => {
    const windows: Record<string, Partial<Seat>> = { a: { window: '1' }, b: { window: '2' }, c: { window: '3' }, x: { window: '1' }, y: { window: '1' } };
    const book = new PlaceBook(NO_PLACES);
    const at = (stand: Stand, now: number, more = windows) => {
        const list = seats(stand, more);
        return shown(list, book.update(list, true, now));
    };
    assert.equal(at({ a: 'busy', b: 'busy', c: 'busy' }, 0), 'abc|');
    // Nothing has been written yet, so nobody knows what came before.
    assert.equal(at({ a: 'ended', b: 'busy', c: 'busy', x: 'ready' }, 1), 'xbc|a');
    assert.equal(at({ a: 'ended', b: 'busy', c: 'busy', x: 'ended', y: 'ready' }, 2), 'ybc|ax');
    assert.equal(at({ a: 'ended', b: 'busy', c: 'busy', x: 'ended', y: 'ready' }, 9000), 'ybc|ax');
    assert.deepEqual([...(book.places.heirs ?? [])], [['a', 'x'], ['x', 'y']]);
    // Opened again elsewhere, the old one is a session like any other.
    assert.equal(at({ a: 'busy', b: 'busy', c: 'busy', y: 'ready' }, 9001, { ...windows, a: { window: '4' } }), 'ybca|');
});

test('Places: without a window of the app what is written in the transcript counts, even if it comes later', () => {
    const book = new PlaceBook(NO_PLACES);
    const at = (stand: Stand, now: number, more: Record<string, Partial<Seat>> = {}) => {
        const list = seats(stand, more);
        return shown(list, book.update(list, true, now));
    };
    assert.equal(at({ a: 'busy', b: 'busy' }, 0), 'ab|');
    assert.equal(at({ a: 'ended', b: 'busy', x: 'busy' }, 1), 'bx|a');
    assert.equal(at({ a: 'ended', b: 'busy', x: 'busy' }, 2, { x: { previous: 'a' } }), 'xb|a');
    // Whoever is still open keeps its place.
    assert.equal(at({ b: 'busy', x: 'busy', z: 'busy' }, 3, { z: { previous: 'b' } }), 'xbz|');
});

test('Moved by hand: the spot goes over to the session after /clear, the old one does not keep it', () => {
    const [spot, other] = [{ x: 0.5, y: 0.6 }, { x: 0.1, y: 0.1 }];
    assert.deepEqual(passOn({ a: spot, b: other }, 'a', 'x'), { x: spot, b: other });
    const moved = { b: other };
    assert.equal(passOn(moved, 'a', 'x'), moved);
});

test('Places: the other device keeps its places while the connection is gone', () => {
    const book = new PlaceBook(NO_PLACES);
    const device = (isAway: boolean) => ({ device: { id: 'mac', isAway } });
    const at = (stand: Stand, isAway: boolean, now: number) => {
        const list = seats(stand, { 'mac/b': device(isAway), 'mac/c': device(isAway) });
        return shown(list, book.update(list, true, now)).replaceAll('mac/', '');
    };
    assert.equal(at({ a: 'busy', 'mac/b': 'asks', 'mac/c': 'busy', d: 'busy' }, false, 0), 'bacd|');
    assert.equal(at({ a: 'busy', 'mac/b': 'asks', 'mac/c': 'busy', d: 'busy' }, true, 1000), 'bacd|');
    // Nobody can answer there any more.
    assert.equal(at({ a: 'busy', 'mac/b': 'busy', 'mac/c': 'busy', d: 'busy' }, true, 2 * MINUTE), 'abcd|');
    assert.equal(at({ a: 'busy', d: 'busy' }, true, 3 * MINUTE), 'ad|');
    assert.equal(at({ a: 'busy', 'mac/b': 'busy', 'mac/c': 'busy', d: 'busy' }, false, 60 * MINUTE), 'abcd|');
    // Closed over there.
    at({ a: 'busy', 'mac/c': 'busy', d: 'busy' }, false, 61 * MINUTE);
    at({ a: 'busy', 'mac/c': 'busy', d: 'busy' }, false, 62 * MINUTE);
    assert.equal(at({ a: 'busy', 'mac/b': 'busy', 'mac/c': 'busy', d: 'busy' }, false, 63 * MINUTE), 'acdb|');
});

test('Places: while the hand is on the cards nothing moves, afterwards everything is made up for', () => {
    const book = new PlaceBook(NO_PLACES);
    const before = book.update(seats({ a: 'busy', b: 'busy', c: 'busy' }), true, 0);
    const list = seats({ a: 'ended', b: 'busy', c: 'asks', d: 'busy' });
    const after = book.update(list, true, 1);
    assert.equal(shown(list, { ...before, staying: new Set(['a', 'b', 'c']) }), 'abcd|');
    assert.equal(shown(list, after), 'cbd|a');
});

test('Places: workers follow below in the order of their sessions and push nobody aside', () => {
    const nodes = [{ id: 'w2', lead: 'b' }, { id: 'a' }, { id: 'w1', lead: 'b' }, { id: 'b' }, { id: 'v', lead: 'a' }].map((node) => ({ isOpen: true, state: 'busy' as const, ...node }));
    const { open, workers } = seated(nodes, { order: ['b', 'w1', 'a', 'w2'], waiting: ['a'] });
    assert.deepEqual([open, workers].map((list) => list.map(({ id }) => id)), [['a', 'b'], ['v', 'w1', 'w2']]);
});

test('Grid: with the hand on it a question does not move anything either', () => {
    const graph = graphOf(3, { tasks: false, tools: false, notes: false, ended: false });
    for (const node of graph.nodes) if (node.kind === 'session') Object.assign(node, { project: 'p0', state: node.id === 's2' ? 'asks' : 'busy' });
    const rows = (places: Places) => [...arrange({ ...graph, places }, { ...getOptions(), layout: 'matrix' } as MapOptions, { width: 1500, height: 860 }).targets].flatMap(([id, { row }]) => (row === undefined ? [] : [id]));
    const order = ['s0', 's1', 's2'];
    assert.deepEqual(rows({ order, waiting: [], staying: new Set(order) }), order);
    assert.deepEqual(rows({ order, waiting: ['s2'] }), ['s2', 's0', 's1']);
});

const WINDOWS = [{ width: 1280, height: 700 }, { width: 1512, height: 860 }, { width: 1728, height: 1000 }, { width: 2560, height: 1300 }, { width: 3440, height: 1354 }, { width: 5120, height: 1354 }];
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

function graphOf(open: number, has: { tasks: boolean; tools: boolean; notes: boolean; ended: boolean }) {
    const node = (id: string, kind: MapNode['kind'], more: Partial<MapNode> = {}): MapNode => ({ id, kind, isOpen: true, content: { title: id } as MapNode['content'], metrics: { recent: 0, state: 0, tools: 0, messages: 0, duration: 0, name: 0 }, scores: { recent: '', state: '', tools: '', messages: '', duration: '', name: '' }, search: id, ...more });
    const many = (amount: number, make: (index: number) => MapNode) => Array.from({ length: amount }, (_, index) => make(index));
    const nodes = [
        ...many(open, (index) => node(`s${index}`, 'session', { state: index % 4 === 3 ? 'asks' : 'busy' })),
        ...(has.ended ? many(9, (index) => node(`e${index}`, 'session', { state: 'ended', isOpen: false })) : []),
        ...many(7, (index) => node(`p${index}`, 'project', { isActive: index < 3 })),
        ...(has.tasks ? many(12, (index) => node(`t${index}`, 'task')) : []),
        ...(has.tools ? many(8, (index) => node(`w${index}`, 'tool')) : []),
        ...(has.notes ? many(4, (index) => node(`f${index}`, 'folder')).concat(many(6, (index) => node(`n${index}`, 'note', { parent: `f${index % 4}` }))) : []),
    ];
    return { nodes, byId: new Map(nodes.map((entry) => [entry.id, entry])), edges: [], neighbors: new Map(), openTasks: has.tasks ? 12 : 0, places: { order: nodes.map(({ id }) => id), waiting: [] } };
}

test('Sizes: open sessions keep size and place whatever else is shown, in at most two columns', () => {
    for (const window of WINDOWS) {
        const world = worldSize({ layout: 'map' }, window);
        for (const open of [1, 2, 4, 7, 12, 30]) {
            let first: string | undefined;
            for (let bits = 0; bits < 16; bits++) {
                const has = { tasks: (bits & 1) > 0, tools: (bits & 2) > 0, notes: (bits & 4) > 0, ended: (bits & 8) > 0 };
                const what = `${window.width}, ${open} open, ${JSON.stringify(has)}`;
                const { targets } = arrange(graphOf(open, has), { ...getOptions(), layout: 'map' } as MapOptions, world);
                const own = Array.from({ length: open }, (_, index) => targets.get(`s${index}`)?.rect);
                assert.ok(own.every((rect) => rect !== undefined), `${what}: one is missing`);
                assert.ok(new Set(own.map((rect) => rect?.x)).size <= 2, `${what}: more than two columns`);
                first ??= JSON.stringify(own);
                assert.equal(JSON.stringify(own), first, what);
                const all = [...targets.values()].filter(({ parent }) => !parent).map(({ rect }) => rect);
                for (const [index, a] of all.entries()) {
                    assert.ok(a.x >= 0 && a.x + a.w <= world.width && a.y + a.h <= world.height, `${what}: outside`);
                    for (const b of all.slice(index + 1)) assert.ok(!overlap(a, b), `${what}: cards overlap`);
                }
            }
        }
    }
});

test('Sizes: up to six open sessions have large cards, more only make them lower', () => {
    for (const window of WINDOWS) {
        const world = worldSize({ layout: 'map' }, window);
        const heightFor = (open: number) => sessionGrid(open, 9, world.width, { y: 0, h: world.height * 0.91 })[0];
        const [few, many] = [heightFor(4), heightFor(12)];
        assert.ok(few && many && few.w >= 350 && few.w === many.w && few.h >= 200, `${window.width}: ${few?.w} x ${few?.h}`);
        assert.ok(many.h > 60 && many.h < few.h);
    }
});

test('Sizes: what is hidden leaves its room to the others, but none becomes larger than needed', () => {
    const width = 2800;
    const [all, few] = [areasFor(['projects', 'tasks', 'tools', 'notes'], width), areasFor(['projects', 'tasks'], width)];
    const size = ([from, to]: readonly [number, number]) => Math.round((to - from) * width);
    assert.ok(size(few.projects) > size(all.projects) && size(few.tasks) > size(all.tasks));
    assert.deepEqual([size(few.projects), size(few.tasks)], [980, 640]);
    assert.ok(Math.abs(all.projects[0] - few.projects[0]) < 1e-9);
});

test('Moved by hand: a card stays exactly where it was put, whatever comes to the front', () => {
    const graph = graphOf(5, { tasks: false, tools: false, notes: false, ended: false });
    const options = { ...getOptions(), layout: 'map', moved: { s1: { x: 0.5, y: 0.6, isPlace: true } } } as MapOptions;
    const spot = (waiting: string[]) => arrange({ ...graph, places: { ...graph.places, waiting } }, options, { width: 2800, height: 860 }).targets.get('s1')?.rect;
    assert.deepEqual([spot([])?.x, spot([])?.y], [1400, 516]);
    assert.deepEqual(spot(['s4']), spot([]));
});
