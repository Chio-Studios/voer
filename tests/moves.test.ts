import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countAt } from '../src/renderer/map/effects.ts';
import { wholeLines } from '../src/renderer/map/whole-lines.ts';
import { carried, setOff, swing, type Mover } from '../src/renderer/map/moves.ts';

const card = (x = 0, y = 0): Mover => ({ world: { x, y }, vx: 0, vy: 0, lift: 0 });
const FRAME = 1 / 60;

/** Runs until everything lies still and answers with what happened on the way. */
function run(item: Mover, goal: { x: number; y: number }, most = 120) {
    const seen = { frames: 0, highest: 0, farthest: 0, start: -1 };
    for (; seen.frames < most; seen.frames++) {
        const before = item.world.x;
        const isDone = swing(item, goal, FRAME);
        if (seen.start < 0 && item.world.x !== before) seen.start = seen.frames;
        seen.highest = Math.max(seen.highest, item.lift);
        seen.farthest = Math.max(seen.farthest, item.world.x);
        if (isDone) break;
    }
    return seen;
}

test('Moves: only the card that changed places is carried, the others make room', () => {
    assert.deepEqual([...carried(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c'])], ['d']);
    assert.deepEqual([...carried(['a', 'b', 'c', 'd'], ['b', 'c', 'd', 'a'])], ['a']);
    assert.deepEqual([...carried(['a', 'b'], ['b', 'a'])], ['b']);
    assert.deepEqual([...carried(['a', 'b', 'c'], ['a', 'b', 'c'])], []);
    // One that is new or gone only makes the others move up.
    assert.deepEqual([...carried(['a', 'b', 'c'], ['new', 'a', 'c'])], []);
});

test('Moves: a carried card is lifted, swings a little past its place and lies flat in the end', () => {
    const item = card();
    setOff([{ item, goal: { x: 300, y: 0 }, isCarried: true }]);
    const { frames, highest, farthest } = run(item, { x: 300, y: 0 });
    assert.ok(highest > 0.7 && highest <= 1, String(highest));
    assert.ok(farthest > 301 && farthest < 312, String(farthest));
    assert.ok(frames < 55, String(frames));
    assert.deepEqual([item.lift, item.vx, item.vy, item.move], [0, 0, 0, undefined]);
});

test('Moves: the others stay flat and set off one after the other, but none waits long', () => {
    const items = Array.from({ length: 12 }, () => card());
    setOff(items.map((item) => ({ item, goal: { x: 100, y: 0 }, isCarried: false })));
    const runs = items.map((item) => run(item, { x: 100, y: 0 }));
    assert.ok((runs[0]?.start ?? 0) < (runs[2]?.start ?? 0) && (runs[2]?.start ?? 0) < (runs[4]?.start ?? 0));
    assert.ok(Math.max(...runs.map(({ start }) => start)) * FRAME <= 0.17);
    assert.ok(runs.every(({ highest }) => highest === 0));
});

test('Moves: another destination on the way goes on from where the card is, at the speed it has', () => {
    const item = card();
    setOff([{ item, goal: { x: 300, y: 0 }, isCarried: true }]);
    for (let frame = 0; frame < 8; frame++) swing(item, { x: 300, y: 0 }, FRAME);
    const [x, vx, lift] = [item.world.x, item.vx, item.lift];
    setOff([{ item, goal: { x: 0, y: 200 }, isCarried: false }]);
    assert.deepEqual([item.world.x, item.vx, item.lift, item.move?.wait], [x, vx, lift, 0]);
    swing(item, { x: 0, y: 200 }, 1 / 240);
    assert.ok(Math.abs(item.world.x - x) < 8);
    run(item, { x: 0, y: 200 });
    assert.equal(item.move, undefined);
});

test('Numbers count to exactly the new value, up and down', () => {
    assert.deepEqual([0, 1, 2].map((share) => countAt(38, 71, share)), [38, 71, 71]);
    const steps = [0.1, 0.3, 0.6, 0.9].map((share) => countAt(71, 20, share));
    assert.deepEqual(steps, steps.toSorted((a, b) => b - a));
});

test('Texts: only whole lines, and rounding does not cost one', () => {
    assert.deepEqual([54.4, 53.9, 45, 36, 17, 0].map((height) => wholeLines(height, 18.125)), [3, 3, 2, 2, 0, 0]);
});
