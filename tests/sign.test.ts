import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Steps } from '../src/renderer/lib/sign-life.ts';
import { isState, SIGNS } from '../src/renderer/lib/sign-shapes.ts';

test('Signs: all are drawn with the same commands, so one can turn into the other', () => {
    const commands = Object.values(SIGNS).map((path) => path.replace(/[\d. -]+/g, ''));
    assert.equal(commands.length, 6);
    assert.equal(new Set(commands).size, 1);
    assert.match(commands[0] ?? '', /^ML+ZML+ZML+Z$/);
    assert.equal(new Set(Object.values(SIGNS)).size, 6);
    for (const path of Object.values(SIGNS)) for (const number of path.match(/[\d.]+/g) ?? []) assert.ok(Number(number) >= 0 && Number(number) <= 12);
});

test('Signs: corners stay sharp', () => {
    for (const [state, corner] of [['ready', '6 1.6'], ['ready', '10.5 9.8'], ['ready', '1.5 9.8'], ['asks', '10.8 6'], ['asks', '6 10.8'], ['asks', '6 8.4'], ['done', '5.6 7.4'], ['paused', '8 9.5'], ['ended', '1.8 10.2'], ['ended', '7.8 6']] as const) assert.ok(new RegExp(`[ML]${corner}(L|Z)`).test(SIGNS[state]), `${state} ${corner}`);
    assert.deepEqual(['busy', 'pull', 'constructor'].map(isState), [true, false, false]);
});

test('Steps: one wave each, many at once are summed up, and the last one is not lost', (context) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    let waves = 0;
    let now = 0;
    const steps = new Steps(() => void waves++);
    const pass = (time: number) => {
        now += time;
        context.mock.timers.tick(time);
    };
    steps.see(40, now);
    assert.equal(waves, 0, 'what was there at the start is no step');
    steps.see(41, now);
    assert.equal(waves, 1);
    for (let count = 42; count < 52; count++) {
        pass(50);
        steps.see(count, now);
    }
    assert.equal(waves, 1);
    pass(1800);
    assert.equal(waves, 2);
    pass(5000);
    steps.see(51, now);
    assert.equal(waves, 2);
    steps.see(3, now);
    steps.see(52, now);
    assert.equal(waves, 3);
    steps.see(53, now);
    steps.stop();
    pass(5000);
    assert.equal(waves, 3, 'nothing runs off after the work');
    steps.see(60, now);
    assert.equal(waves, 3);
    steps.see(61, now);
    assert.equal(waves, 4);
});
