import { hits, line, type BarPlan, type Chord, type Note, type Score, type Variant } from '../score.ts';
import type { Style } from '../styles.ts';
import { frequency } from '../Studio.ts';
import { t } from '../../../../texts/index.ts';

const C: Chord = { root: 48, tones: [60, 64, 67] };
const G: Chord = { root: 43, tones: [59, 62, 67] };
const Am: Chord = { root: 45, tones: [57, 60, 64] };
const F: Chord = { root: 41, tones: [57, 60, 65] };
const Em: Chord = { root: 40, tones: [59, 64, 67] };

const arpeggio = (tones: number[], pace: number) => Array.from({ length: 16 / pace }, (_, index): Note => ({ voice: 'arp', at: index * pace, pitch: tones[index % tones.length]!, length: pace * 0.9, gain: 0.5 }));
const lead = ({ random, wander }: BarPlan, steps: number[], chance: number, length = 1.8) => steps.filter(() => random() < chance).map((at): Note => ({ voice: 'lead', at, pitch: wander(), length, gain: 0.55 }));
const bassOn = (root: number, steps: number[], fifths: number[], length = 2) => steps.map((at): Note => ({ voice: 'bass', at, pitch: fifths.includes(at) ? root + 7 : root, length, gain: 0.8 }));

const level: Variant = {
    name: 'Level 1',
    tempo: [122, 134],
    swing: 0,
    tone: 1,
    write: (plan) => {
        const { chord: { root, tones }, energy } = plan;
        const notes = arpeggio(tones, energy === 0 ? 4 : energy === 1 ? 2 : 1);
        if (energy === 0) return notes;
        notes.push(...bassOn(root, [0, 3, 6, 8, 11, 14], [6, 14]));
        if (energy === 1) return notes;
        notes.push(...hits('kick', [0, 8, 10], 0.8), ...hits('snare', [4, 12], 0.7), ...hits('hat', [2, 6, 10, 14], 0.45));
        if (energy === 2) return notes;
        return [...notes, ...lead(plan, [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], 0.5)];
    },
};

/** The boss fight: fast, minor, the bass hammers through. */
const boss: Variant = {
    get name() { return t.overview.bossFight; },
    tempo: [154, 168],
    swing: 0,
    tone: 1.1,
    progressions: [[Am, Am, F, G], [Am, Em, F, Em], [Am, G, F, Em]],
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        const notes = arpeggio(tones, energy === 0 ? 4 : energy === 1 ? 2 : 1);
        if (energy === 0) return notes;
        notes.push(...bassOn(root, [0, 2, 4, 6, 8, 10, 12, 14], bar % 2 === 1 ? [12, 14] : [], 1.2));
        if (energy === 1) return notes;
        notes.push(...hits('kick', [0, 4, 8, 12], 0.8), ...hits('snare', [4, 12], 0.65), ...hits('hat', [2, 6, 10, 14], 0.45), ...hits('snare', bar % 4 === 3 ? [13, 14, 15] : [], 0.45));
        if (energy === 2) return notes;
        return [...notes, ...lead(plan, [0, 1, 2, 4, 6, 7, 8, 10, 12, 14, 15], 0.55, 1)];
    },
};

/** Leisurely, in groups of three against the straight beat. */
const cave: Variant = {
    get name() { return t.overview.underwater; },
    tempo: [90, 100],
    swing: 0.2,
    tone: 0.7,
    write: (plan) => {
        const { chord: { root, tones }, energy } = plan;
        const waves = (steps: number[]) => steps.map((at, index): Note => ({ voice: 'arp', at, pitch: tones[index % tones.length]! + (index % 2 ? 12 : 0), length: 2.6, gain: 0.46 }));
        const notes = waves(energy === 0 ? [0, 6, 12] : [0, 3, 6, 9, 12, 14]);
        if (energy === 0) return notes;
        notes.push(...bassOn(root, [0, 6, 12], [12], 4));
        if (energy === 1) return notes;
        notes.push(...hits('kick', [0, 6], 0.7), ...hits('snare', [8], 0.5), ...hits('hat', [3, 9, 12, 14], 0.3));
        if (energy === 2) return notes;
        return [...notes, ...lead(plan, [0, 3, 6, 9, 12], 0.6, 3)];
    },
};

const score: Score = {
    progressions: [[C, G, Am, F], [Am, F, C, G], [F, G, Em, Am], [C, Am, F, G]],
    scale: [72, 74, 76, 79, 81, 84, 86, 88],
    variants: [level, boss, cave],
    fill: hits('snare', [8, 10, 12, 13, 14, 15], 0.6),
    motifs: { done: line('lead', [79, 84, 88, 91], { every: 1, gain: 0.8, last: 6 }), asks: line('lead', [76, 81], { every: 2, gain: 0.8, last: 5 }) },
};

export const chiptune: Style = {
    id: 'chiptune',
    name: '8-Bit',
    score,
    level: 0.5,
    brightness: [6000, 1200],
    instruments: (studio) => {
        const echo = studio.echo(3, 0.25, 0.25);
        const square = (at: number, { pitch, length, gain }: Note, loudness: number) => {
            const end = at + length * studio.step;
            const body = studio.held(at, { peak: gain * loudness, attack: 0.002, end }, studio.mix);
            body.connect(echo);
            studio.tone(at, end, { type: 'square', frequency: frequency(pitch) }, body);
        };
        return {
            arp: (at, note) => square(at, note, 0.09),
            lead: (at, note) => square(at, note, 0.14),
            bass: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step;
                studio.tone(at, end, { type: 'triangle', frequency: frequency(pitch) }, studio.held(at, { peak: gain * 0.34, attack: 0.002, end }, studio.mix));
            },
            kick: (at, { gain }) => studio.drum(at, { gain: gain * 0.6, from: 210, to: 50, fall: 0.07, length: 0.14 }),
            snare: (at, { gain }) => studio.hiss(at, gain * 0.32, 0.11, { type: 'highpass', frequency: 1200 }),
            hat: (at, { gain }) => studio.hiss(at, gain * 0.2, 0.03, { type: 'highpass', frequency: 6000 }),
        };
    },
};
