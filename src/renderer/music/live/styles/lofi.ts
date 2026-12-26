import { hit, line, type Chord, type Score, type Variant } from '../score.ts';
import { perform, type Song } from '../song.ts';
import type { Style } from '../styles.ts';
import { t } from '../../../../texts/index.ts';
import { lofiInstruments } from './lofi-sound.ts';
import { bossa, cassette, cellar, garden, house, night } from './lofi-songs.ts';

/** `name` as a function, since a text is only read when it is needed. */
const variant = (name: () => string, song: Song, frame: Pick<Variant, 'tempo' | 'swing' | 'tone'>): Variant => ({ get name() { return name(); }, ...frame, begin: (random) => perform(song, random) });

/** The songs bring their own chords along. */
const home: Chord = { root: 36, tones: [52, 55, 59, 62] };

const score: Score = {
    progressions: [[home], [home]],
    scale: [67, 69, 72, 74, 76, 79, 81, 84],
    variants: [
        variant(() => t.overview.cassette, cassette, { tempo: [70, 76], swing: 0.2, tone: 1 }),
        variant(() => 'Nylon', garden, { tempo: [76, 82], swing: 0.12, tone: 1.1 }),
        variant(() => 'Jazz-Hop', cellar, { tempo: [82, 90], swing: 0.3, tone: 1.05 }),
        variant(() => t.overview.atNight, night, { tempo: [60, 66], swing: 0.1, tone: 0.85 }),
        variant(() => 'Bossa', bossa, { tempo: [116, 126], swing: 0.04, tone: 1.1 }),
        variant(() => 'Lofi House', house, { tempo: [106, 114], swing: 0.12, tone: 0.95 }),
    ],
    fill: [hit('snare', 12, 0.7), hit('snare', 14, 0.22), hit('snare', 15, 0.32)],
    motifs: { done: line('lead', [72, 76, 79, 84], { every: 1, gain: 0.55, last: 8 }), asks: line('lead', [74, 79], { every: 3, gain: 0.55, last: 8 }) },
    stay: [62, 88],
};

export const lofi: Style = { id: 'lofi', name: 'Lofi', score, level: 0.8, brightness: [4200, 1300], instruments: lofiInstruments };
