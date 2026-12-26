import { BARS_PER_PART, hit, hits, line, type BarPlan, type Chord, type Note, type Score, type Variant } from '../score.ts';
import type { Style } from '../styles.ts';
import { frequency } from '../Studio.ts';
import { t } from '../../../../texts/index.ts';

/** Power chord: root, fifth, octave. A distorted third would sound like mud. */
const power = (root: number): Chord => ({ root, tones: [root, root + 7, root + 12] });
const [E, G, A, B, C, D] = [40, 43, 45, 47, 48, 50].map(power) as [Chord, Chord, Chord, Chord, Chord, Chord];
const EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];
const KICKS = [[0, 6, 8], [0, 8, 10], [0, 3, 8, 11], [0, 7, 10]];

const licks = ({ random, wander }: BarPlan, steps: number[], chance: number, long = 0.25) => steps.filter(() => random() < chance).map((at): Note => ({ voice: 'lead', at, pitch: wander(), length: random() < long ? 4 : 1.9, gain: 0.5 }));
/** Calm: a relaxed, clean guitar picks the chord. */
const picked = ({ chord: { tones }, random }: BarPlan, steps: number[], length: number) => steps.map((at, index): Note => ({ voice: 'keys', at, pitch: tones[[0, 1, 2, 1, 2, 1][index % 6]!]! + (index % 3 === 2 ? 12 : 0), length, gain: 0.5 + random() * 0.12 }));
const strum = (tones: number[], at: number, length: number, gain: number) => tones.map((pitch): Note => ({ voice: 'guitar', at, pitch, length, gain }));
const chug = (tones: number[], steps: number[], length = 1.4) => steps.flatMap((at) => tones.slice(0, 2).map((pitch): Note => ({ voice: 'chug', at, pitch, length, gain: at % 4 === 0 ? 0.9 : 0.7 })));
const bassOn = (root: number, steps: number[], length = 1.8) => steps.map((at): Note => ({ voice: 'bass', at, pitch: root - 12, length, gain: at % 8 === 0 ? 0.85 : 0.68 }));
const crashOn = (bar: number) => (bar % (BARS_PER_PART / 2) === 0 ? [hit('crash', 0, 0.7)] : []);

const straight: Variant = {
    get name() { return t.overview.straightAhead; },
    tempo: [116, 128],
    swing: 0,
    tone: 1,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar, random } = plan;
        const isEnd = bar % (BARS_PER_PART / 2) === BARS_PER_PART / 2 - 1;
        if (energy === 0) return picked(plan, [0, 2, 4, 8, 10, 12], 6);
        const bass = bassOn(root, EIGHTHS);
        if (energy === 1) return [...chug(tones, EIGHTHS), ...bass, ...hits('kick', [0, 8], 0.85), ...hits('hat', [0, 4, 8, 12], 0.4)];
        const pattern = Math.floor(random() * 3);
        const riff = pattern === 0 ? [...strum(tones, 0, 6, 0.9), ...strum(tones, 6, 4, 0.8), ...chug(tones, [10, 12, 14])] : pattern === 1 ? [...strum(tones, 0, 3, 0.9), ...chug(tones, [4, 6]), ...strum(tones, 8, 7, 0.85)] : strum(tones, 0, 15, 0.9);
        const isFill = isEnd && energy === 3;
        const drums = [...hits('kick', KICKS[Math.floor(random() * KICKS.length)]!, 0.92), ...hits('snare', isFill ? [4, 10, 12, 13, 14, 15] : [4, 12], 0.8), ...hits('hat', isFill ? [0, 2, 4, 6, 8] : EIGHTHS, 0.5), ...crashOn(bar)];
        if (energy === 2) return [...riff, ...bass, ...drums];
        return [...riff, ...bass, ...drums, ...licks(plan, bar % 2 === 1 ? [0, 2, 3, 4, 6, 8, 10, 11, 12, 14] : [8, 10, 12, 14], 0.55)];
    },
};

/** Twice as urgent: eighths without a break and the snare on every second beat. */
const punk: Variant = {
    name: 'Punk',
    tempo: [164, 178],
    swing: 0,
    tone: 1.15,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        if (energy === 0) return picked(plan, [0, 4, 8, 12], 5);
        const bass = bassOn(root, EIGHTHS);
        if (energy === 1) return [...chug(tones, EIGHTHS), ...bass, ...hits('kick', [0, 8], 0.85), ...hits('hat', [0, 4, 8, 12], 0.4)];
        const riff = bar % 4 === 3 ? [...strum(tones, 0, 3.6, 0.85), ...strum(tones, 4, 3.6, 0.85), ...strum(tones, 8, 7, 0.9)] : EIGHTHS.flatMap((at) => strum(tones, at, 1.7, at % 4 === 0 ? 0.8 : 0.62));
        const drums = [...hits('kick', bar % 2 === 0 ? [0, 6, 8, 10] : [0, 2, 8, 10], 0.9), ...hits('snare', [4, 12], 0.85), ...hits('hat', EIGHTHS, 0.45), ...crashOn(bar)];
        if (energy === 2) return [...riff, ...bass, ...drums];
        return [...riff, ...bass, ...drums, ...licks(plan, bar % 4 === 3 ? EIGHTHS : [0, 4, 6, 8, 12, 14], 0.5)];
    },
};

/** Half tempo: big, long chords and the snare only on the three. */
const ballad: Variant = {
    get name() { return t.overview.ballad; },
    tempo: [74, 84],
    swing: 0,
    tone: 0.85,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        const clean = picked(plan, [0, 2, 4, 6, 8, 10, 12, 14], 6);
        if (energy === 0) return clean;
        const bass = bassOn(root, [0, 6, 8, 14], 3);
        if (energy === 1) return [...clean, ...bass, ...hits('kick', [0, 10], 0.8), ...hits('hat', [0, 4, 8, 12], 0.34)];
        const wall = [...strum(tones, 0, 9.5, 0.85), ...strum(tones, 10, 5.5, 0.7)];
        const drums = [...hits('kick', bar % 2 === 0 ? [0, 7, 10] : [0, 3, 10], 0.92), hit('snare', 8, 0.9), ...hits('hat', EIGHTHS, 0.38), ...crashOn(bar)];
        if (energy === 2) return [...clean, ...wall, ...bass, ...drums];
        return [...clean, ...wall, ...bass, ...drums, ...licks(plan, [0, 3, 4, 6, 8, 11, 12, 14], 0.42, 0.6)];
    },
};

/** Triplets as every blues band plays them: long, short, long, short. */
const SHUFFLE = [0, 2.67, 4, 6.67, 8, 10.67, 12, 14.67];
const shuffle: Variant = {
    name: 'Blues Shuffle',
    tempo: [108, 122],
    swing: 0,
    tone: 0.95,
    progressions: [[E, E, E, E, A, A, E, E, B, A, E, B], [A, A, E, E, B, A, E, E]],
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        if (energy === 0) return picked(plan, [0, 4, 6.67, 8, 12, 14.67], 4);
        // Fifth and sixth alternating above the root.
        const boogie = SHUFFLE.flatMap((at, index) => [root, root + (index % 4 < 2 ? 7 : 9)].map((pitch): Note => ({ voice: energy === 1 ? 'chug' : 'guitar', at, pitch, length: index % 2 ? 1 : 2.2, gain: index % 2 ? 0.6 : 0.78 })));
        const bass = [0, 4, 7, 9].map((step, beat): Note => ({ voice: 'bass', at: beat * 4, pitch: root - 12 + step, length: 3.4, gain: beat === 0 ? 0.85 : 0.7 }));
        if (energy === 1) return [...boogie, ...bass, ...hits('kick', [0, 8], 0.82), ...hits('hat', [0, 4, 8, 12], 0.36)];
        const drums = [...hits('kick', [0, 6.67, 8], 0.9), ...hits('snare', [4, 12], 0.82), ...hits('hat', SHUFFLE, 0.42), ...crashOn(bar)];
        if (energy === 2) return [...boogie, ...bass, ...drums];
        const answer = bar % 2 === 1 ? licks(plan, SHUFFLE, 0.7) : licks(plan, [12, 14.67], 0.6);
        return [...boogie, ...bass, ...drums, ...(bar % 4 === 2 ? strum(tones, 8, 6, 0.5) : []), ...answer];
    },
};

/** Gallop: one long and two short, bass drum and guitar in step. */
const gallop: Variant = {
    get name() { return t.overview.gallop; },
    tempo: [136, 150],
    swing: 0,
    tone: 1.05,
    progressions: [[E, E, C, D], [E, G, A, C], [A, C, E, B]],
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        const steps = [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15];
        if (energy === 0) return picked(plan, [0, 3, 6, 8, 11, 14], 4);
        const bass = bassOn(root, steps, 0.9);
        if (energy === 1) return [...chug(tones, steps, 0.8), ...bass, ...hits('kick', [0, 8], 0.85), ...hits('hat', [0, 4, 8, 12], 0.4)];
        const riff = bar % 2 === 0 ? chug(tones, steps, 0.8) : [...chug(tones, steps.slice(0, 6), 0.8), ...strum(tones, 8, 3.6, 0.9), ...strum(tones, 12, 3.6, 0.85)];
        const drums = [...hits('kick', bar % 2 === 0 ? steps.filter((at) => at % 8 !== 4) : [0, 2, 3, 8, 10], 0.78), ...hits('snare', [4, 12], 0.85), ...hits('hat', [0, 4, 8, 12], 0.5), ...crashOn(bar)];
        if (energy === 2) return [...riff, ...bass, ...drums];
        return [...riff, ...bass, ...drums, ...licks(plan, [0, 1, 2, 3, 4, 6, 8, 9, 10, 11, 12, 14], bar % 4 >= 2 ? 0.7 : 0.3)];
    },
};

const score: Score = {
    progressions: [[E, C, G, D], [E, G, A, C], [E, E, G, A], [C, D, E, E], [A, C, E, B]],
    scale: [64, 67, 69, 71, 74, 76, 79, 81, 83],
    variants: [straight, punk, ballad, shuffle, gallop],
    fill: hits('snare', [8, 10, 11, 12, 13, 14, 15], 0.8),
    motifs: { done: [...line('lead', [71, 74, 76, 83], { every: 1, gain: 0.8, last: 10 }), hit('crash', 3, 0.6)], asks: line('lead', [74, 81], { every: 3, gain: 0.75, last: 8 }) },
};

export const rock: Style = {
    id: 'rock',
    name: 'Rock',
    score,
    level: 0.45,
    brightness: [5200, 1400],
    instruments: (studio) => {
        const rhythm = studio.amplifier(7, 0.17, 3600);
        const solo = studio.amplifier(9, 0.15, 4200);
        const echo = studio.echo(3, 0.3, 0.3);
        const soloOut = studio.gain(1, solo);
        const strings = (at: number, end: number, pitch: number, target: AudioNode) => {
            // Two slightly detuned strings sound like a doubled recording.
            for (const detune of [-6, 6]) studio.tone(at, end, { type: 'sawtooth', frequency: frequency(pitch), detune }, target);
        };
        return {
            keys: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.6;
                const body = studio.envelope(at, { peak: gain * 0.2, attack: 0.004, end }, studio.mix);
                body.connect(echo);
                studio.tone(at, end, { type: 'triangle', frequency: frequency(pitch + 12) }, body);
                studio.tone(at, at + 0.3, { type: 'sawtooth', frequency: frequency(pitch + 12) }, studio.envelope(at, { peak: gain * 0.035, attack: 0.002, end: at + 0.3 }, studio.mix));
            },
            guitar: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step;
                strings(at, end, pitch, studio.held(at, { peak: gain * 0.17, attack: 0.004, end }, rhythm));
            },
            chug: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step;
                strings(at, end, pitch, studio.filter({ type: 'lowpass', frequency: 620, Q: 1.2 }, studio.envelope(at, { peak: gain * 0.3, attack: 0.003, end }, rhythm)));
            },
            bass: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step;
                studio.tone(at, end, { type: 'sawtooth', frequency: frequency(pitch) }, studio.filter({ type: 'lowpass', frequency: 520, Q: 0.8 }, studio.held(at, { peak: gain * 0.21, attack: 0.005, end }, studio.mix)));
            },
            lead: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.12;
                const string = studio.held(at, { peak: gain * 0.5, attack: 0.005, end }, soloOut);
                const tone = studio.tone(at, end, { type: 'sawtooth', frequency: frequency(pitch) }, string);
                // Slid into from below, longer notes get vibrato.
                tone.detune.setValueAtTime(-90, at);
                tone.detune.linearRampToValueAtTime(0, at + 0.045);
                if (length > 2.5) {
                    const depth = new GainNode(studio.context, { gain: 22 });
                    depth.connect(tone.detune);
                    studio.tone(at + 0.18, end, { frequency: 5.6 }, depth);
                }
                studio.tone(at, end, { type: 'triangle', frequency: frequency(pitch) }, studio.envelope(at, { peak: gain * 0.05, attack: 0.005, end }, echo));
            },
            kick: (at, { gain }) => {
                studio.drum(at, { gain: gain * 0.75, from: 165, to: 48, fall: 0.06, length: 0.24 });
                studio.hiss(at, gain * 0.12, 0.012, { type: 'highpass', frequency: 2500 });
            },
            snare: (at, { gain }) => {
                studio.hiss(at, gain * 0.5, 0.2, { type: 'bandpass', frequency: 2400, Q: 0.5 });
                studio.drum(at, { gain: gain * 0.42, from: 260, to: 175, fall: 0.04, length: 0.14 });
            },
            hat: (at, { gain }) => studio.hiss(at, gain * 0.24, 0.07, { type: 'highpass', frequency: 6500 }),
            crash: (at, { gain }) => studio.hiss(at, gain * 0.24, 1.5, { type: 'highpass', frequency: 4200 }),
        };
    },
};
