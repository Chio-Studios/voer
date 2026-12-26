import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveEngine } from '../src/renderer/music/live/LiveEngine.ts';
import { STYLES, type Style } from '../src/renderer/music/live/styles.ts';
import { perform } from '../src/renderer/music/live/song.ts';
import * as songs from '../src/renderer/music/live/styles/lofi-songs.ts';
import { lofi } from '../src/renderer/music/live/styles/lofi.ts';
import { randomFrom, STEPS, type Note } from '../src/renderer/music/live/score.ts';
import * as tones from '../src/renderer/music/live/tones.ts';

/** Node has no Web Audio: these stand-ins only remember who is connected to whom and what is running. */
class FakeParam {
    value = 0;
    automationRate = 'a-rate';
    owner: FakeNode;
    constructor(owner: FakeNode) { this.owner = owner; }
    setValueAtTime() {}
    linearRampToValueAtTime() {}
    exponentialRampToValueAtTime() {}
    setTargetAtTime(value: number) { this.value = value; }
}
class FakeNode {
    static all: FakeNode[] = [];
    targets: FakeNode[] = [];
    params = new Map<string, FakeParam>();
    /** A computed strike has an end by itself, only a loop does not. */
    loop: boolean;
    constructor(_context?: unknown, options?: { loop?: boolean; buffer?: unknown }) {
        this.loop = options?.loop ?? !options?.buffer;
        FakeNode.all.push(this);
        for (const name of ['gain', 'frequency', 'detune', 'pan', 'delayTime']) this.params.set(name, new FakeParam(this));
        return new Proxy(this, { get: (node, name) => Reflect.get(node, name) ?? node.params.get(String(name)) });
    }
    connect(target: FakeNode | FakeParam) {
        this.targets.push(target instanceof FakeParam ? target.owner : target);
        return target;
    }
    disconnect() { this.targets = []; }
}
class FakeSource extends FakeNode {
    running = false;
    ends = false;
    start() { this.running = true; }
    stop() { this.ends = true; }
}
const fakes = Object.fromEntries(['Gain', 'BiquadFilter', 'DynamicsCompressor', 'WaveShaper', 'Delay', 'Convolver', 'StereoPanner', 'ChannelMerger'].map((name) => [`${name}Node`, class extends FakeNode {}]));
Object.assign(globalThis, fakes, { AudioParam: FakeParam, OscillatorNode: class extends FakeSource {}, AudioBufferSourceNode: class extends FakeSource {} });

function play(style: Style) {
    FakeNode.all = [];
    const destination = new FakeNode();
    const context = { currentTime: 0, sampleRate: 8000, destination, createBuffer: (sides: number, length: number) => {
        const data = Array.from({ length: sides }, () => new Float32Array(length));
        return { length, getChannelData: (side: number) => data[side] };
    } };
    const engine = new LiveEngine(context as unknown as BaseAudioContext, style, 7);
    engine.setEnergy(3);
    engine.fill(20);
    const sources = FakeNode.all.filter((node) => node instanceof FakeSource);
    return { engine, destination, sources, endless: sources.filter((source) => source.running && !source.ends && source.loop) };
}

const reaches = (from: FakeNode, to: FakeNode, without?: FakeNode, seen = new Set<FakeNode>()): boolean => from === to || (from !== without && !seen.has(from) && (seen.add(from), from.targets.some((next) => reaches(next, to, without, seen))));

for (const variant of lofi.score.variants) {
    const style: Style = { ...lofi, score: { ...lofi.score, variants: [variant] } };

    test(`Lofi, ${variant.name}: what runs through ends with the engine`, () => {
        const { engine, endless } = play(style);
        assert.ok(endless.length > 0);
        engine.dispose();
        assert.equal(endless.filter((source) => !source.ends).length, 0);
    });

    test(`Lofi, ${variant.name}: volume and pause apply to every sound`, () => {
        const { engine, destination, sources } = play(style);
        const output = Reflect.get(engine, 'output') as FakeNode;
        assert.ok(sources.every((source) => reaches(source, destination) && !reaches(source, destination, output)));
        engine.stop();
        assert.equal(output.params.get('gain')!.value, 0);
    });
}

test('The other styles keep nothing running between their notes', () => {
    for (const style of STYLES.filter(({ id }) => id !== 'lofi')) assert.equal(play(style).endless.length, 0, style.name);
});

const PLAN = { chord: { root: 36, tones: [] }, bars: 24, random: () => 0.5, wander: () => 72 };
const tuneOf = (notes: Note[], voice: string) => notes.filter((note) => note.voice === voice && note.pitch > 66).map(({ at, pitch }) => `${at}:${pitch}`).join(' ');

for (const [name, song] of Object.entries(songs)) {
    test(`${name}: four bars fit together and every line is complete`, () => {
        for (const { chords, hand, bass, tunes, reply } of song.sheets) {
            assert.equal(chords.length, 8);
            for (const line of [...hand, ...bass]) assert.equal(line.length, STEPS, line);
            for (const [at, pitch, length] of [...tunes.flat(), ...reply]) assert.ok(at >= 0 && at < 64 && pitch > 60 && length > 0, `${at}`);
            assert.deepEqual(tunes[0].slice(0, 4), tunes[1].slice(0, 4), 'question and answer begin alike');
        }
        for (const { kick, snare, hat, ghosts, extra, more } of song.grooves) for (const line of [kick, snare, hat, ghosts, extra, more?.line ?? []].flat()) assert.equal(line.length, STEPS, line);
    });

    test(`${name}: the tune returns, the beat waits at the beginning and breathes in the middle`, () => {
        for (let seed = 0; seed < 8; seed++) {
            const write = perform(song, randomFrom(seed));
            const bars = Array.from({ length: PLAN.bars }, (_, bar) => write({ ...PLAN, energy: 3, bar }));
            const beats = Array.from({ length: 6 }, (_, part) => bars.slice(part * 4, part * 4 + 4).some((notes) => notes.some(({ voice }) => voice === 'kick')));
            assert.deepEqual(beats, [false, true, true, false, true, true]);
            const tune = bars.map((notes) => tuneOf(notes, song.tune.voice));
            assert.notEqual(tune[8], '');
            assert.equal(tune[8], tune[16]);
            assert.deepEqual(bars[8]!.filter(({ voice }) => voice === 'bass'), bars[16]!.filter(({ voice }) => voice === 'bass'));
        }
    });
}

test('Computed strikes are clean: right pitch, no overload, silent at both ends', () => {
    const RATE = 22_050;
    const { rain, ...strikes } = tones;
    for (const [name, tone] of Object.entries(strikes)) {
        const data = tone(RATE, 220);
        assert.ok(data.every((value) => Math.abs(value) <= 1.001), name);
        assert.ok(Math.abs(data[0]!) < 0.05 && Math.abs(data.at(-1)!) < 0.01, name);
    }
    for (const tone of [tones.softFork, tones.hardFork, tones.felt, tones.nylon, tones.upright, tones.vibraphone]) {
        const data = tone(RATE, 220).subarray(2000, 12_000);
        const strength = (frequency: number) => Math.hypot(...[Math.sin, Math.cos].map((wave) => data.reduce((sum, value, index) => sum + value * wave((2 * Math.PI * frequency * index) / RATE), 0)));
        assert.ok(strength(220) > 3 * strength(233.1) && strength(220) > 3 * strength(207.7));
    }
    for (const side of rain(8000, 4)) assert.ok(side.every(Number.isFinite) && side.some((value) => Math.abs(value) > 0.01));
});
