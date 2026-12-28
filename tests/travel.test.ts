import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MapCamera } from '../src/renderer/map/MapCamera.ts';
import { MapCamera as Camera } from '../src/renderer/map/MapCamera.ts';
import { CARD_AT, HeldWindow } from '../src/renderer/map/HeldWindow.ts';
import type { Item, Stage } from '../src/renderer/map/scene.ts';
import { sounds } from '../src/renderer/lib/sound.ts';
import { onTheWay } from '../src/renderer/map/travel.ts';

const FRAME = 1 / 60;
// There is no sound outside the window.
sounds.playPanelDock = () => undefined;

function world(isTable = false) {
    const camera: MapCamera = new Camera();
    camera.size = camera.world = { width: 1500, height: 900 };
    camera.spot = camera.home;
    const rect = { x: 40, y: 300, w: 360, h: 200 };
    const item = { id: 'a', world: rect, base: rect } as Item;
    const stages: (Stage | undefined)[] = [];
    let left = 0;
    const items = new Map([['a', item]]);
    const held = new HeldWindow({ camera, hooks: { onStage: (stage) => stages.push(stage), onLeave: () => void left++ }, itemOf: (id) => items.get(id), isTable: () => isTable, request: () => undefined });
    const run = (frames: number) => {
        for (let frame = 0; frame < frames; frame++) {
            camera.fly(FRAME, false);
            held.stage(FRAME);
        }
    };
    return { camera, item, items, held, stages, run, left: () => left };
}

test('Window: while it is being built it lies invisibly on its card and does not go away', () => {
    const { held, stages, run, left } = world();
    held.take('a', true);
    run(30);
    assert.equal(left(), 0);
    assert.ok(stages.every((stage) => stage?.opacity === 0 && !stage.isLive));
});

test('Window: grows out of its card, fades in on the way and ends large', () => {
    const { camera, item, held, stages, run } = world();
    held.take('a', true);
    held.setOff();
    camera.go(camera.fitting(item.world, 1));
    camera.arriving = 'a';
    run(120);
    const seen = stages.flatMap((stage) => stage ?? []);
    assert.ok((seen[0]?.share ?? 1) < 0.4 && seen[0]?.opacity === 0);
    assert.ok(seen.every((stage, index) => index === 0 || stage.share >= (seen[index - 1]?.share ?? 0)));
    assert.ok(seen.filter(({ opacity = 1 }) => opacity > 0.05 && opacity < 0.95).length >= 3);
    assert.equal(held.isAsleep, true);
});

test('Window: turning back on the way goes on from where it is', () => {
    const { camera, item, held, stages, run, left } = world();
    held.take('a', true);
    held.setOff();
    camera.go(camera.fitting(item.world, 1));
    camera.arriving = 'a';
    run(14);
    const before = stages.at(-1)?.share ?? 0;
    assert.ok(before > CARD_AT);
    held.shrink(true);
    run(1);
    const after = stages.at(-1)?.share ?? 0;
    const [step, way] = [Math.log(before / after), Math.log(before / camera.shareOf({ ...item.world, w: item.world.w / camera.spot.z }))];
    assert.ok(after < before && step / way < 0.2, 'no more than the first step of every way back');
    run(60);
    assert.equal(left(), 1);
    assert.equal(held.isOpen, false);
});

test('Window: in the table it comes out of its row, without a card it only appears', () => {
    for (const hasCard of [true, false]) {
        const { items, held, stages, run, left } = world(true);
        if (!hasCard) items.clear();
        held.take('a', true);
        held.setOff();
        run(1);
        const first = stages.at(-1);
        assert.ok(first?.isAlone && (first.opacity ?? 1) < 0.5);
        assert.ok(hasCard ? first.share < 0.45 && first.y < 440 : first.share > 0.9 && first.y === 450, `${first.share}`);
        run(120);
        assert.equal(held.isAsleep, true);
        held.shrink(true);
        run(120);
        assert.equal(left(), 1);
    }
});

test('Window: if the card vanishes on the way back, it goes on fading instead of becoming large again', () => {
    const { camera, item, items, held, stages, run, left } = world();
    held.take('a');
    held.settleIn();
    run(1);
    assert.equal(held.isAsleep, true);
    held.shrink(true);
    run(3);
    assert.equal(held.isReturning, true);
    const before = stages.at(-1);
    items.clear();
    run(1);
    const next = stages.at(-1);
    assert.ok(before && next);
    assert.deepEqual([next.share, next.x, next.y], [before.share, before.x, before.y], 'no leap in size or place');
    assert.ok((next.opacity ?? 1) <= (before.opacity ?? 1));
    run(120);
    assert.equal(left(), 1);
    assert.ok(camera.shareOf(item.world) < CARD_AT);
});

test('Window: another one that opens during the way back stays large', () => {
    const { camera, items, item, held, run, left } = world();
    items.set('b', { ...item, id: 'b', world: { x: 700, y: 100, w: 360, h: 200 } } as Item);
    held.take('a');
    held.settleIn();
    run(1);
    held.shrink(true);
    run(5);
    held.take('b');
    held.settleIn();
    run(120);
    assert.equal(left(), 0);
    assert.equal(held.id, 'b');
    assert.equal(held.isAsleep, true);
    assert.equal(camera.goal, undefined);
});

test('Window: after /clear it stays large and goes back to the card of the new session', () => {
    const { items, item, held, stages, run, left } = world();
    items.set('ended', { ...item, id: 'ended', world: { x: 40, y: 860, w: 360, h: 30 } } as Item);
    held.take('ended');
    held.settleIn();
    run(1);
    held.rename('a');
    run(5);
    assert.equal(held.isAsleep, true);
    assert.equal(left(), 0);
    held.shrink(true);
    run(12);
    const last = stages.findLast((stage) => stage !== undefined);
    assert.ok(last && last.y < 700, `${last?.y}`);
    run(120);
    assert.equal(left(), 1);
});

test('Window: a card scrolled out of view is not flown to, neither there nor back', () => {
    const { camera, item, held, stages, run, left } = world();
    item.world = { ...item.world, y: 1400 };
    held.take('a', true);
    held.setOff();
    run(120);
    assert.equal(held.isAsleep, true);
    held.shrink(true);
    run(120);
    assert.equal(left(), 1);
    assert.equal(camera.spot.z, 1);
    assert.ok(stages.every((stage) => !stage || (stage.isAlone && stage.y === 450)));
});

test('Title: begins and ends exactly in its place', () => {
    const [from, to] = [{ x: 10, y: 200, size: 15 }, { x: 260, y: 20, size: 12.5 }];
    assert.deepEqual(onTheWay(from, to, 0), from);
    assert.deepEqual(onTheWay(from, to, 1), to);
    const middle = onTheWay(from, to, 0.5);
    assert.ok(middle.x === 135 && middle.y === 110 && middle.size > 12.5 && middle.size < 15);
});
