import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionState } from '../src/shared/types.ts';
import { energyOf, moodText, motifsBetween } from '../src/renderer/music/live/mood.ts';
import { Composer, STEPS, swung, type Energy, type Score, type Variant } from '../src/renderer/music/live/score.ts';
import { STYLES } from '../src/renderer/music/live/styles.ts';

const only = (score: Score, variant: Variant): Score => ({ ...score, variants: [variant] });
const notesOf = (score: Score, energy: Energy) => {
    const composer = new Composer(score, 7);
    return Array.from({ length: 32 }, () => composer.nextBar(energy).notes).flat();
};

for (const { name, score } of STYLES) {
    for (const variant of score.variants) {
        test(`${name}, ${variant.name}: je mehr los ist, desto voller`, () => {
            const own = only(score, variant);
            const counts = ([0, 1, 2, 3] as Energy[]).map((energy) => notesOf(own, energy).length);
            assert.deepEqual(counts, [...counts].sort((a, b) => a - b));
            assert.ok(new Set(counts).size === 4, counts.join());
            const quiet = new Set(notesOf(own, 0).map((note) => note.voice));
            for (const voice of ['kick', 'snare', 'lead'] as const) assert.ok(!quiet.has(voice));
            const full = new Set(notesOf(own, 3).map((note) => note.voice));
            for (const voice of ['bass', 'kick', 'snare', 'hat'] as const) assert.ok(full.has(voice), voice);
        });
    }

    test(`${name}: Noten liegen im Takt, Melodie und Motive in der Tonart`, () => {
        const inScale = new Set(score.scale.map((pitch) => pitch % 12));
        for (let seed = 0; seed < 20; seed++) {
            const composer = new Composer(score, seed);
            for (let bar = 0; bar < 80; bar++) {
                const { notes, swing } = composer.nextBar(3);
                for (const note of notes) {
                    assert.ok(note.at >= 0 && swung(note.at, swing) < STEPS, `${note.voice} bei ${note.at}`);
                    assert.ok(note.gain > 0 && note.gain <= 1);
                    if (note.voice === 'lead') assert.ok(inScale.has((note.pitch - composer.shift) % 12), String(note.pitch));
                }
            }
        }
        for (const note of [...score.motifs.done, ...score.motifs.asks]) if (note.voice === 'lead') assert.ok(inScale.has(note.pitch % 12), `Motiv ${note.pitch}`);
    });

    test(`${name}: wechselt von selbst Spielart und Tempo, etwa jede Minute und nie auf dieselbe`, () => {
        const composer = new Composer(score, 11);
        const parts: { variant: string; seconds: number; tempo: number }[] = [];
        for (let bar = 0; bar < 600; bar++) {
            const { variant, beatsPerMinute } = composer.nextBar(2);
            const last = parts.at(-1);
            if (last?.variant === variant) Object.assign(last, { seconds: last.seconds + (60 / beatsPerMinute) * 4, tempo: beatsPerMinute });
            else parts.push({ variant, seconds: 0, tempo: beatsPerMinute });
        }
        parts.pop();
        assert.deepEqual(new Set(parts.map(({ variant }) => variant)), new Set(score.variants.map((variant) => variant.name)));
        for (const { variant, seconds } of parts) assert.ok(seconds > 25 && seconds < 105, `${variant} ${seconds}`);
        const tempos = parts.map(({ tempo }) => tempo);
        assert.ok(Math.max(...tempos) / Math.min(...tempos) > 1.4, tempos.join());
        const before = composer.nextBar(2).variant;
        composer.skip();
        assert.notEqual(composer.nextBar(2).variant, before);
    });

    test(`${name}: gleicher Anfang, gleiches Stück`, () => {
        const piece = (seed: number) => {
            const composer = new Composer(score, seed);
            return [composer.nextBar(3), composer.nextBar(2), composer.nextBar(3)];
        };
        assert.deepEqual(piece(3), piece(3));
        assert.notDeepEqual(piece(3), piece(4));
    });
}

test('Own music: mood from sessions and input', () => {
    assert.deepEqual([energyOf(0, 60_000), energyOf(0, 0), energyOf(1, 60_000), energyOf(2, 0), energyOf(9, 0)], [0, 1, 1, 3, 3]);
    assert.deepEqual([moodText(0, 0), moodText(0, 1), moodText(1, 1), moodText(3, 3)], ['ruhig, gerade ist nichts los', 'spielt mit dir', '1 Session arbeitet', '3 Sessions arbeiten']);
    const before = new Map<string, SessionState>([['a', 'busy'], ['b', 'busy'], ['c', 'done'], ['d', 'busy']]);
    const now = [{ id: 'a', state: 'done' as const }, { id: 'b', state: 'asks' as const }, { id: 'c', state: 'done' as const }, { id: 'd', state: 'done' as const, lead: 'a' }, { id: 'neu', state: 'asks' as const }];
    assert.deepEqual(motifsBetween(before, now), ['done', 'asks']);
});
