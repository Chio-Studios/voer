import { hit, hits, line, STEPS, type BarPlan, type Chord, type Note, type Score, type Variant, type Voice } from '../score.ts';
import type { Style } from '../styles.ts';
import { frequency } from '../Studio.ts';
import { t } from '../../../../texts/index.ts';

const Dm9: Chord = { root: 38, tones: [53, 57, 60, 64] };
const G13: Chord = { root: 43, tones: [53, 57, 59, 64] };
const Cmaj9: Chord = { root: 36, tones: [52, 55, 59, 62] };
const Am9: Chord = { root: 33, tones: [52, 55, 59, 60] };
const Fmaj9: Chord = { root: 41, tones: [52, 55, 57, 60] };
const Em7: Chord = { root: 40, tones: [50, 55, 59, 62] };
const Fm6: Chord = { root: 41, tones: [53, 56, 60, 62] };

type Tools = Pick<BarPlan, 'random'>;

/** One chord, slightly broken, as if someone played it by hand. */
const strum = ({ random }: Tools, voice: Voice, tones: number[], at: number, length: number, gain: number) => tones.map((pitch, index): Note => ({ voice, at: at + index * 0.12, pitch, length, gain: gain * (0.85 + random() * 0.15) }));
const low = (pitch: number, at: number, length: number, gain: number): Note => ({ voice: 'bass', pitch, at, length, gain });
const melody = ({ random, wander }: BarPlan, voice: Voice, steps: number[], chance: number, length: number) => steps.filter(() => random() < chance).map((at): Note => ({ voice, at, pitch: wander(), length, gain: 0.34 + random() * 0.12 }));

const tape: Variant = {
    get name() { return t.overview.cassette; },
    tempo: [70, 78],
    swing: 0.28,
    tone: 1,
    write: (plan) => {
        const { chord: { root, tones }, energy, random } = plan;
        const again = random();
        const notes = [...strum(plan, 'keys', tones, 0, energy === 0 ? 15 : 9, 0.62), ...(energy > 0 && again < 0.75 ? strum(plan, 'keys', tones, again < 0.4 ? 10 : 7, 5, 0.4) : [])];
        if (energy === 0) return notes;
        notes.push(low(root, 0, 6, 0.8), low(root, 7, 2, 0.5), low(random() < 0.35 ? root + 7 : root, 10, 4, 0.68), hit('kick', 0, 0.9), hit('kick', random() < 0.6 ? 10 : 7, 0.7));
        if (energy === 1) return notes;
        notes.push(hit('snare', 4, 0.62), hit('snare', 12, 0.66), ...Array.from({ length: STEPS / 2 }, (_, index) => hit('hat', index * 2, (index % 2 ? 0.42 : 0.28) * (0.8 + random() * 0.2))));
        if (energy === 2) return notes;
        if (random() < 0.6) notes.push(hit('hat', 15, 0.2), hit('hat', 13, 0.16));
        return [...notes, ...melody(plan, 'lead', [2, 4, 6, 9, 12, 14], 0.38, 3)];
    },
};

/** Nylon guitar on the off-beats, the swaying bass below. */
const bossa: Variant = {
    name: 'Bossa',
    tempo: [116, 128],
    swing: 0.04,
    tone: 1.25,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar, random } = plan;
        const strokes = bar % 2 === 0 ? [0, 6, 10] : [2, 6, 12];
        const notes = energy === 0 ? strum(plan, 'guitar', tones, 0, 8, 0.6).concat(strum(plan, 'guitar', tones, 10, 5, 0.42)) : strokes.flatMap((at) => strum(plan, 'guitar', tones, at, 3, at === 0 ? 0.62 : 0.5));
        if (energy === 0) return notes;
        notes.push(low(root, 0, 5, 0.78), low(root + 7, 6, 2, 0.55), low(root + 7, 8, 5, 0.7), low(root, 14, 2, 0.5), hit('kick', 0, 0.6), hit('kick', 8, 0.55));
        if (energy === 1) return notes;
        // The rim of the drum plays the clave over two bars.
        notes.push(...hits('snare', bar % 2 === 0 ? [0, 6, 12] : [4, 10], 0.4), ...hits('hat', [0, 2, 4, 6, 8, 10, 12, 14], 0.22));
        if (energy === 2) return notes;
        return [...notes, ...hits('hat', [3, 11], 0.12), ...melody(plan, random() < 0.5 ? 'arp' : 'lead', [0, 3, 6, 8, 10, 14], 0.42, 4)];
    },
};

/** Walking bass and dry drums as on an old hip-hop record. */
const jazzhop: Variant = {
    name: 'Jazz-Hop',
    tempo: [88, 98],
    swing: 0.34,
    tone: 1.15,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar, random } = plan;
        const stabs = [[0, 7], [3, 10], [0, 6, 11]][Math.floor(random() * 3)]!;
        const notes = energy === 0 ? strum(plan, 'keys', tones, 0, 7, 0.58).concat(strum(plan, 'keys', tones, 8, 6, 0.4)) : stabs.flatMap((at) => strum(plan, 'keys', tones, at, 2.5, 0.52));
        if (energy === 0) return notes;
        notes.push(...[root, root + 7, root + 12, root + (random() < 0.5 ? 7 : 5)].map((pitch, beat) => low(pitch, beat * 4, 3.4, beat === 0 ? 0.8 : 0.62)), ...hits('kick', bar % 2 === 0 ? [0, 3, 10] : [0, 7, 10], 0.8));
        if (energy === 1) return notes;
        notes.push(...hits('snare', [4, 12], 0.7), ...hits('snare', [7, 9].filter(() => random() < 0.45), 0.2), ...hits('hat', [0, 2, 4, 6, 8, 10, 12, 14], 0.36));
        if (energy === 2) return notes;
        return [...notes, ...hits('hat', [5, 13], 0.18), ...melody(plan, 'arp', [1, 2, 4, 7, 8, 10, 11, 14], 0.45, 2)];
    },
};

/** Half tempo, lots of air: broken chords and just one snare per bar. */
const drift: Variant = {
    get name() { return t.overview.atNight; },
    tempo: [60, 67],
    swing: 0.12,
    tone: 0.75,
    write: (plan) => {
        const { chord: { root, tones }, energy, random } = plan;
        const notes = [0, 3, 6, 9].map((at, index): Note => ({ voice: 'keys', at, pitch: tones[index % tones.length]!, length: 10 - index, gain: 0.52 + random() * 0.08 }));
        if (energy === 0) return notes;
        notes.push(low(root, 0, 12, 0.8), hit('kick', 0, 0.8), hit('kick', 11, 0.45));
        if (energy === 1) return notes;
        notes.push(hit('snare', 8, 0.6), ...hits('hat', [2, 6, 10, 14], 0.26));
        if (energy === 2) return notes;
        return [...notes, { voice: 'keys', at: 12, pitch: tones[1]! + 12, length: 5, gain: 0.34 }, hit('hat', 15, 0.14), ...melody(plan, 'arp', [1, 4, 7, 10, 13], 0.5, 5)];
    },
};

/** Straight bass drum on every beat, chords in between: clearly faster, but soft. */
const house: Variant = {
    name: 'Lofi House',
    tempo: [108, 116],
    swing: 0.14,
    tone: 0.95,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        const notes = energy === 0 ? strum(plan, 'keys', tones, 0, 15, 0.56).concat(strum(plan, 'keys', [tones[0]!], 10, 4, 0.3)) : (bar % 2 === 0 ? [2, 6, 10, 14] : [2, 5, 10, 13]).flatMap((at) => strum(plan, 'keys', tones, at, 1.8, 0.44));
        if (energy === 0) return notes;
        notes.push(...[0, 3, 8, 11].map((at, index) => low(index === 3 ? root + 12 : root, at, 2.2, 0.66)), ...hits('kick', [0, 4, 8, 12], 0.78));
        if (energy === 1) return notes;
        notes.push(...hits('snare', [4, 12], 0.46), ...hits('hat', [2, 6, 10, 14], 0.44));
        if (energy === 2) return notes;
        return [...notes, ...hits('hat', [0, 3, 7, 8, 11, 15], 0.14), ...melody(plan, 'lead', [0, 3, 6, 8, 11, 14], 0.4, 2.5)];
    },
};

const score: Score = {
    progressions: [[Dm9, G13, Cmaj9, Am9], [Fmaj9, Em7, Dm9, Cmaj9], [Am9, Fmaj9, Cmaj9, G13], [Fmaj9, Fm6, Cmaj9, Am9]],
    scale: [67, 69, 72, 74, 76, 79, 81, 84],
    variants: [tape, bossa, jazzhop, drift, house],
    fill: [hit('snare', 10, 0.24), hit('snare', 12, 0.5), hit('snare', 14, 0.34), hit('snare', 15, 0.44)],
    motifs: { done: line('lead', [72, 76, 79, 84], { every: 1, gain: 0.55, last: 8 }), asks: line('lead', [74, 79], { every: 3, gain: 0.55, last: 8 }) },
};

export const lofi: Style = {
    id: 'lofi',
    name: 'Lofi',
    score,
    level: 1,
    brightness: [2600, 900],
    instruments: (studio) => {
        const chords = studio.gain(1, studio.mix);
        const echo = studio.echo(3, 0.34);
        return {
            // Electric piano: a sine that a second one briefly roughens, slightly detuned as from an old tape.
            keys: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.7;
                const carrier = studio.tone(at, end, { frequency: frequency(pitch), detune: Math.sin(at * 0.9) * 7 }, studio.envelope(at, { peak: gain * 0.15, attack: 0.012, end }, chords));
                studio.tone(at, at + 0.5, { frequency: frequency(pitch) * 2 }, studio.envelope(at, { peak: frequency(pitch) * 0.9, attack: 0.004, end: at + 0.5 }, carrier.frequency));
            },
            // Nylon guitar: soft attack that fades quickly.
            guitar: (at, { pitch, length, gain }) => {
                const end = at + Math.max(0.5, length * studio.step) + 0.35;
                studio.tone(at, end, { type: 'triangle', frequency: frequency(pitch) }, studio.envelope(at, { peak: gain * 0.17, attack: 0.004, end }, chords));
                studio.tone(at, at + 0.12, { frequency: frequency(pitch) * 4 }, studio.envelope(at, { peak: gain * 0.03, attack: 0.002, end: at + 0.12 }, chords));
            },
            // Vibraphone: bright attack, long sustain with echo.
            arp: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.9;
                const body = studio.envelope(at, { peak: gain * 0.17, attack: 0.003, end }, studio.mix);
                body.connect(echo);
                studio.tone(at, end, { frequency: frequency(pitch) }, body);
                studio.tone(at, at + 0.35, { frequency: frequency(pitch) * 4 }, studio.envelope(at, { peak: gain * 0.035, attack: 0.002, end: at + 0.35 }, studio.mix));
            },
            bass: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.08;
                studio.tone(at, end, { frequency: frequency(pitch) }, studio.envelope(at, { peak: gain * 0.34, attack: 0.02, end }, studio.mix));
                studio.tone(at, end, { type: 'triangle', frequency: frequency(pitch + 12) }, studio.envelope(at, { peak: gain * 0.07, attack: 0.02, end }, studio.mix));
            },
            lead: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.5;
                const body = studio.envelope(at, { peak: gain * 0.2, attack: 0.008, end }, studio.mix);
                body.connect(echo);
                studio.tone(at, end, { frequency: frequency(pitch), detune: Math.sin(at * 1.3) * 5 }, body);
                studio.tone(at, at + 0.25, { frequency: frequency(pitch) * 3 }, studio.envelope(at, { peak: gain * 0.025, attack: 0.004, end: at + 0.25 }, studio.mix));
            },
            kick: (at, { gain }) => {
                studio.drum(at, { gain: gain * 0.62, from: 120, to: 46, fall: 0.09, length: 0.32 });
                // The chords briefly make room for the bass drum, which creates the typical breathing.
                chords.gain.setTargetAtTime(0.62, at, 0.012);
                chords.gain.setTargetAtTime(1, at + 0.09, 0.13);
            },
            snare: (at, { gain }) => {
                studio.hiss(at, gain * 0.36, 0.17, { type: 'bandpass', frequency: 1900, Q: 0.7 });
                studio.tone(at, at + 0.1, { type: 'triangle', frequency: 190 }, studio.envelope(at, { peak: gain * 0.16, attack: 0.003, end: at + 0.1 }, studio.mix));
            },
            hat: (at, { gain }) => studio.hiss(at, gain * 0.3, 0.05, { type: 'highpass', frequency: 7200 }),
        };
    },
};
