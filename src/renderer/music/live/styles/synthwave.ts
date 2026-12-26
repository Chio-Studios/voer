import { hits, line, type BarPlan, type Chord, type Note, type Score, type Variant } from '../score.ts';
import type { Style } from '../styles.ts';
import { frequency } from '../Studio.ts';
import { t } from '../../../../texts/index.ts';

const Am: Chord = { root: 45, tones: [57, 60, 64, 69] };
const F: Chord = { root: 41, tones: [57, 60, 65, 69] };
const C: Chord = { root: 36, tones: [55, 60, 64, 67] };
const G: Chord = { root: 43, tones: [55, 59, 62, 67] };
const Dm: Chord = { root: 38, tones: [57, 62, 65, 69] };
const Em: Chord = { root: 40, tones: [55, 59, 64, 67] };

const pad = (tones: number[], energy: number) => tones.map((pitch): Note => ({ voice: 'keys', at: 0, pitch, length: 15.5, gain: energy === 0 ? 0.7 : 0.5 }));
const lead = ({ random, wander }: BarPlan, steps: number[], chance: number, length = 3) => steps.filter(() => random() < chance).map((at): Note => ({ voice: 'lead', at, pitch: wander(), length, gain: 0.5 }));
const arpeggio = (tones: number[], steps: number[], gain: number) => steps.map((at, index): Note => ({ voice: 'arp', at, pitch: tones[index % tones.length]! + 12, length: 1, gain: at % 4 === 0 ? gain : gain * 0.72 }));
const ALL = Array.from({ length: 16 }, (_, at) => at);

const cruise: Variant = {
    get name() { return t.overview.coastalRoad; },
    tempo: [92, 102],
    swing: 0,
    tone: 1,
    write: (plan) => {
        const { chord: { root, tones }, energy } = plan;
        const notes = pad(tones, energy);
        if (energy === 0) return notes;
        for (let at = 0; at < 16; at += 2) notes.push({ voice: 'bass', at, pitch: at % 8 === 6 ? root + 12 : root, length: 1.6, gain: at % 4 === 0 ? 0.8 : 0.62 });
        notes.push(...hits('kick', energy === 1 ? [0, 8] : [0, 4, 8, 12], 0.85));
        if (energy === 1) return notes;
        notes.push(...hits('snare', [4, 12], 0.75), ...hits('hat', [2, 6, 10, 14], 0.5));
        if (energy === 2) return notes;
        return [...notes, ...arpeggio(tones, ALL, 0.5), ...lead(plan, [0, 3, 6, 8, 11, 14], 0.4)];
    },
};

/** Fast and driven, the bass runs through in sixteenths. */
const chase: Variant = {
    get name() { return t.overview.chase; },
    tempo: [122, 134],
    swing: 0,
    tone: 1.2,
    write: (plan) => {
        const { chord: { root, tones }, energy, bar } = plan;
        const notes = pad(tones, energy);
        if (energy === 0) return notes;
        for (const at of ALL.filter((step) => step % 4 !== 0)) notes.push({ voice: 'bass', at, pitch: at % 4 === 3 ? root + 12 : root, length: 0.9, gain: 0.7 });
        notes.push(...hits('kick', [0, 4, 8, 12], 0.85));
        if (energy === 1) return notes;
        notes.push(...hits('snare', [4, 12], 0.7), ...hits('snare', bar % 4 === 3 ? [14, 15] : [], 0.45), ...hits('hat', [2, 6, 10, 14], 0.55), ...hits('hat', [0, 4, 8, 12], 0.25));
        if (energy === 2) return notes;
        return [...notes, ...arpeggio(tones, [0, 3, 6, 9, 12, 14], 0.55), ...lead(plan, [0, 2, 4, 8, 10, 12], 0.42, 1.8)];
    },
};

/** Slow and wide, the snare only on the three. */
const neon: Variant = {
    get name() { return t.overview.neonRain; },
    tempo: [72, 82],
    swing: 0,
    tone: 0.8,
    write: (plan) => {
        const { chord: { root, tones }, energy } = plan;
        const notes = pad(tones, energy);
        if (energy === 0) return notes;
        for (const [at, length] of [[0, 5], [6, 1.6], [8, 5], [14, 1.6]] as const) notes.push({ voice: 'bass', at, pitch: at === 14 ? root + 7 : root, length, gain: 0.78 });
        notes.push(...hits('kick', [0, 10], 0.88));
        if (energy === 1) return notes;
        notes.push(...hits('snare', [8], 0.85), ...hits('hat', [2, 4, 6, 10, 12, 14], 0.34));
        if (energy === 2) return notes;
        return [...notes, ...arpeggio(tones, [0, 2, 4, 6, 8, 10, 12, 14], 0.46), ...lead(plan, [2, 6, 10, 14], 0.5, 5)];
    },
};

const score: Score = {
    progressions: [[Am, F, C, G], [F, G, Am, Em], [Dm, F, Am, G], [Am, C, G, F]],
    scale: [69, 72, 74, 76, 79, 81, 84, 86],
    variants: [cruise, chase, neon],
    fill: hits('snare', [8, 10, 12, 13, 14, 15], 0.6),
    motifs: { done: line('lead', [72, 76, 79, 84], { every: 1, gain: 0.7, last: 10 }), asks: line('lead', [74, 79], { every: 3, gain: 0.7, last: 8 }) },
};

export const synthwave: Style = {
    id: 'synthwave',
    name: 'Synthwave',
    score,
    level: 0.8,
    brightness: [3600, 1500],
    instruments: (studio) => {
        const chords = studio.gain(1, studio.mix);
        const echo = studio.echo(3, 0.4, 0.45);
        return {
            keys: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step;
                const body = studio.envelope(at, { peak: gain * 0.07, attack: 0.35, end: end + 0.5 }, chords);
                const soft = studio.filter({ type: 'lowpass', frequency: 1300, Q: 0.7 }, body);
                for (const detune of [-9, 8]) studio.tone(at, end + 0.4, { type: 'sawtooth', frequency: frequency(pitch), detune }, soft);
            },
            bass: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step;
                const pluck = studio.filter({ type: 'lowpass', frequency: 900, Q: 4 }, studio.held(at, { peak: gain * 0.2, attack: 0.004, end }, chords));
                pluck.frequency.setValueAtTime(1100, at);
                pluck.frequency.exponentialRampToValueAtTime(240, end);
                studio.tone(at, end, { type: 'sawtooth', frequency: frequency(pitch) }, pluck);
            },
            arp: (at, { pitch, gain }) => {
                const body = studio.envelope(at, { peak: gain * 0.055, attack: 0.004, end: at + studio.step * 1.5 }, chords);
                body.connect(echo);
                studio.tone(at, at + studio.step * 1.5, { type: 'square', frequency: frequency(pitch) }, body);
            },
            lead: (at, { pitch, length, gain }) => {
                const end = at + length * studio.step + 0.35;
                const body = studio.envelope(at, { peak: gain * 0.12, attack: 0.012, end }, studio.mix);
                body.connect(echo);
                for (const detune of [-7, 7]) studio.tone(at, end, { type: 'sawtooth', frequency: frequency(pitch), detune }, body);
            },
            kick: (at, { gain }) => {
                studio.drum(at, { gain: gain * 0.7, from: 150, to: 45, fall: 0.08, length: 0.3 });
                chords.gain.setTargetAtTime(0.45, at, 0.01);
                chords.gain.setTargetAtTime(1, at + 0.1, 0.1);
            },
            snare: (at, { gain }) => {
                studio.hiss(at, gain * 0.42, 0.3, { type: 'bandpass', frequency: 1700, Q: 0.4 });
                studio.drum(at, { gain: gain * 0.35, from: 230, to: 160, fall: 0.05, length: 0.18 });
            },
            hat: (at, { gain }) => studio.hiss(at, gain * 0.22, 0.06, { type: 'highpass', frequency: 7500 }),
        };
    },
};
