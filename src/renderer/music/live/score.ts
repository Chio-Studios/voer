export type Voice = 'keys' | 'guitar' | 'chug' | 'arp' | 'bass' | 'kick' | 'snare' | 'hat' | 'crash' | 'lead' | 'pad' | 'felt' | 'rim' | 'brush' | 'rain';

export interface Note {
    voice: Voice;
    /** Start within the bar, in sixteenths. */
    at: number;
    /** Pitch as a MIDI number; drums need none. */
    pitch: number;
    /** In sixteenths. */
    length: number;
    /** 0 to 1. */
    gain: number;
    /** Seconds behind the beat, negative is ahead. */
    late?: number;
}

/** How much is going on: 0 calm, 3 full band. */
export type Energy = 0 | 1 | 2 | 3;
export type Motif = 'done' | 'asks';

export interface Chord {
    root: number;
    tones: number[];
}

/** What a variation knows for writing a bar. */
export interface BarPlan {
    chord: Chord;
    energy: Energy;
    /** Counts from 0 and starts anew with every variation. */
    bar: number;
    /** How many bars the variation has. */
    bars: number;
    random: () => number;
    /** The next note of the wandering melody. */
    wander: () => number;
}

export type Write = (plan: BarPlan) => Note[];

/** One way of playing the style: its own tempo, its own rhythm. After about a minute another one comes. */
export type Variant = VariantFrame & (
    | { write: Write }
    /** Settles everything at the beginning and only then writes bars, so that things can return. Has its own breaks. */
    | { begin: (random: () => number) => Write }
);

interface VariantFrame {
    name: string;
    /** Beats per minute, from to; a different value in between each time. */
    tempo: [number, number];
    /** Share of a sixteenth by which every second one comes late. */
    swing: number;
    /** How bright it sounds, 1 is normal. */
    tone: number;
    /** Its own chord progressions, otherwise those of the style. */
    progressions?: Chord[][];
}

export interface Score {
    progressions: Chord[][];
    /** Notes that fit over every chord of the style; melody and input play from these. */
    scale: number[];
    variants: Variant[];
    /** Drums at the end of a variation, announce the change. */
    fill: Note[];
    /** Finished resolves, a question stays suspended. */
    motifs: Record<Motif, Note[]>;
    /** How long a variation stays, in seconds. */
    stay?: [number, number];
}

/** A finished bar with everything needed to play it. */
export interface Bar {
    notes: Note[];
    beatsPerMinute: number;
    swing: number;
    tone: number;
    variant: string;
}

export const STEPS = 16;
export const BARS_PER_PART = 8;

export const stepSeconds = (beatsPerMinute: number) => 60 / beatsPerMinute / 4;
export const swung = (step: number, swing: number) => (Math.floor(step) % 2 === 1 ? step + swing : step);
export const hit = (voice: Voice, at: number, gain: number): Note => ({ voice, at, pitch: 0, length: 1, gain });
export const hits = (voice: Voice, steps: number[], gain: number) => steps.map((at) => hit(voice, at, gain));
export const line = (voice: Voice, pitches: number[], { every, gain, last }: { every: number; gain: number; last: number }): Note[] => pitches.map((pitch, index) => ({ voice, at: index * every, pitch, length: index === pitches.length - 1 ? last : every, gain }));

/** Randomness with a fixed start, so that a piece can be repeated and checked. */
export function randomFrom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    };
}

const DRUMS = new Set<Voice>(['kick', 'snare', 'hat', 'crash', 'rim', 'brush', 'rain']);
const isPitched = (note: Note) => !DRUMS.has(note.voice);
/** How long a variation stays, in seconds. */
const STAY: [number, number] = [45, 80];
/** By how many semitones a variation is higher or lower. */
const SHIFTS = [-2, 0, 2, 3];
const BREAK_BARS = 4;
const BREAK_CHANCE = 0.35;
/** Per bar the tempo approaches the new one by this share, which sounds like a band and not like a switch. */
const GLIDE = 0.4;
/** Every level makes it a little faster. */
const PUSH = 0.015;

interface Section {
    variant: Variant;
    write: Write;
    tempo: number;
    shift: number;
    bars: number;
    /** The first bars come without bass drum and snare. */
    hasBreak: boolean;
}

/** Writes the music of a style bar by bar and changes the variation by itself. Knows no sound, only notes. */
export class Composer {
    private readonly score: Score;
    private readonly random: () => number;
    /** Separate randomness for the sequence, so that it does not depend on how much is being played. */
    private readonly plan: () => number;
    private section: Section;
    private bar = 0;
    private chords: Chord[];
    /** Bars on the current chord progression. */
    private played = 0;
    private place = 3;
    private tempo: number;

    constructor(score: Score, seed: number, first?: Variant) {
        this.score = score;
        this.random = randomFrom(seed);
        this.plan = randomFrom(seed ^ 0x5f3759df);
        this.section = this.begin(first ?? this.pick(score.variants), false);
        this.tempo = this.section.tempo;
        this.chords = this.pick(this.progressions);
    }

    /** By how many semitones everything is currently shifted, including what input triggers. */
    get shift(): number {
        return this.section.shift;
    }

    private get progressions(): Chord[][] {
        return this.section.variant.progressions ?? this.score.progressions;
    }

    private pick<T>(entries: T[]): T {
        return entries[Math.floor(this.plan() * entries.length)]!;
    }

    private begin(variant: Variant, mayBreak: boolean): Section {
        const between = ([low, high]: [number, number]) => low + this.plan() * (high - low);
        const tempo = between(variant.tempo);
        const parts = Math.max(1, Math.round(between(this.score.stay ?? STAY) / (stepSeconds(tempo) * STEPS * BARS_PER_PART)));
        const section = { variant, tempo, shift: this.pick(SHIFTS), bars: parts * BARS_PER_PART };
        if ('begin' in variant) return { ...section, write: variant.begin(this.plan), hasBreak: false };
        return { ...section, write: variant.write, hasBreak: mayBreak && this.plan() < BREAK_CHANCE };
    }

    /** Another variation from the next bar on. */
    skip(): void {
        const others = this.score.variants.filter((variant) => variant !== this.section.variant);
        this.section = this.begin(this.pick(others.length > 0 ? others : this.score.variants), true);
        this.chords = this.pick(this.progressions);
        this.bar = this.played = 0;
    }

    nextBar(energy: Energy): Bar {
        if (this.bar >= this.section.bars) this.skip();
        else if (this.played >= Math.max(BARS_PER_PART, this.chords.length)) {
            this.chords = this.pick(this.progressions.filter((entry) => entry !== this.chords));
            this.played = 0;
        }
        const { variant, write, tempo, shift, bars, hasBreak } = this.section;
        const bar = this.bar++;
        let notes = write({ chord: this.chords[this.played++ % this.chords.length]!, energy, bar, bars, random: this.random, wander: () => this.wander() });
        if (energy >= 2 && hasBreak && bar < BREAK_BARS) notes = notes.filter(({ voice }) => voice !== 'kick' && voice !== 'snare');
        if (energy >= 2 && bar === bars - 1) notes = this.withFill(notes);
        this.tempo += (tempo * (1 + energy * PUSH) - this.tempo) * GLIDE;
        return { notes: notes.map((note) => (isPitched(note) ? { ...note, pitch: note.pitch + shift } : note)).sort((a, b) => a.at - b.at), beatsPerMinute: this.tempo, swing: variant.swing, tone: variant.tone, variant: variant.name };
    }

    private withFill(notes: Note[]): Note[] {
        const { fill } = this.score;
        const from = Math.min(...fill.map(({ at }) => at));
        return [...notes.filter((note) => isPitched(note) || note.at < from), ...fill];
    }

    /** The melody wanders instead of jumping. */
    wander(): number {
        const { scale } = this.score;
        const step = this.random() < 0.5 ? -1 : 1;
        this.place = Math.max(0, Math.min(scale.length - 1, this.place + (this.random() < 0.25 ? 2 * step : step)));
        return scale[this.place]!;
    }
}
