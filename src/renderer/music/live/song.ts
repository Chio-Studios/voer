import { hit, STEPS, type BarPlan, type Note, type Voice, type Write } from './score.ts';

/** A chord as it is held: the bass note and the notes of the hand, chosen so that few fingers move to the next one. */
export interface Grip {
    root: number;
    tones: number[];
}

/** Start in sixteenths within four bars, pitch, length. */
export type Tune = [at: number, pitch: number, length: number][];

/** Four bars that return. Lines have one sign per sixteenth, `.` lets ring and `_` silences. */
export interface Sheet {
    /** Two chords per bar. */
    chords: Grip[];
    /** Chord hand. Digits are the loudness; letters (a = 1, b = 2 ...) already play the next chord, ahead of the beat. When picking, digits are the string. */
    hand: string[];
    /** R root, r softly, O octave above, 5 fifth, 3 third, a a semitone below the next root, N already the next root. */
    bass: string[];
    /** Question and answer: same beginning, different end. */
    tunes: [Tune, Tune];
    /** What a second instrument throws into the pauses of the first tune. */
    reply: Tune;
}

export interface Groove {
    kick: string[];
    snare: string[];
    hat: string[];
    /** Quiet extras when a lot is going on. */
    ghosts: string[];
    extra: string[];
    /** Any other percussion, from level 2 on. */
    more?: { voice: Voice; line: string[] };
}

export interface Song {
    sheets: Sheet[];
    grooves: Groove[];
    /** Who plays what. */
    hand: { voice: Voice; picks: boolean; gain: number };
    tune: { voice: Voice; gain: number };
    reply: { voice: Voice; gain: number };
    pad: number;
    /** Milliseconds behind the beat per voice. That the parts are not quite together is what makes it sway. */
    late: Partial<Record<Voice, number>>;
    rain?: number;
}

const BARS = 4;
const LOOP = BARS * STEPS;
/** Part of the form, four bars each. */
type Part = 'intro' | 'theme' | 'full' | 'break' | 'rest';

/** First alone, then with beat, in the middle a breath, at the end without tune. */
function formOf(parts: number): Part[] {
    const middle = parts >= 6 ? Math.floor(parts / 2) : -1;
    return Array.from({ length: parts }, (_, index) => (index === 0 ? 'intro' : index === middle ? 'break' : index === parts - 1 ? 'rest' : index === 1 ? 'theme' : 'full'));
}

const joined = (lines: string[]) => Array.from({ length: BARS }, (_, bar) => lines[bar % lines.length]!).join('');
const marks = (line: string) => [...line].flatMap((sign, at) => (sign === '.' ? [] : [{ sign, at }]));
/** Until the next sign, also across the end of the loop. */
const lengths = (line: string, most: number) => {
    const all = marks(line);
    return all.map(({ sign, at }, index) => ({ sign, at, length: Math.min(most, (index + 1 < all.length ? all[index + 1]!.at : LOOP + all[0]!.at) - at) })).filter(({ sign }) => sign !== '_');
};

function handNotes({ chords, hand }: Sheet, { voice, picks, gain }: Song['hand']): Note[] {
    return lengths(joined(hand), 14).flatMap(({ sign, at, length }): Note[] => {
        const half = Math.floor(at / 8);
        const ahead = sign >= 'a';
        const { tones } = chords[(half + (ahead ? 1 : 0)) % chords.length]!;
        if (picks) return [{ voice, at, pitch: tones[(Number(sign) - 1) % tones.length]! + (Number(sign) > tones.length ? 12 : 0), length: 7, gain: gain * (at % 8 === 0 ? 1 : 0.8) }];
        const loud = ((ahead ? sign.charCodeAt(0) - 96 : Number(sign)) / 10) * gain;
        // From bottom to top, as a hand rolls off; the top note sings a little.
        return tones.map((pitch, index) => ({ voice, at, pitch, length, gain: loud * (index === tones.length - 1 ? 1.1 : 0.9), late: index * 0.011 }));
    });
}

function bassNotes({ chords, bass }: Sheet): Note[] {
    return lengths(joined(bass), 9).map(({ sign, at, length }): Note => {
        const half = Math.floor(at / 8);
        const { root, tones } = chords[half]!;
        const next = chords[(half + 1) % chords.length]!.root;
        const third = tones.map((tone) => (tone - root + 120) % 12).find((step) => step === 3 || step === 4) ?? 7;
        const pitch = { R: root, r: root, O: root + 12, 5: root + 7, 3: root + third, a: next - 1, N: next }[sign] ?? root;
        return { voice: 'bass', at, pitch, length: length - 0.3, gain: sign === 'r' || sign === 'a' ? 0.5 : sign === 'R' || sign === 'N' ? 0.8 : 0.66 };
    });
}

const drumNotes = (voice: Voice, lines: string[]) => marks(joined(lines)).map(({ sign, at }) => hit(voice, at, Number(sign) / 10));

/** Turns a song into bars. What was rolled at the beginning stays until the end, so the ear can hold on to something: changes come from the form, not from chance. */
export function perform(song: Song, random: () => number): Write {
    const sheet = song.sheets[Math.floor(random() * song.sheets.length)]!;
    const groove = song.grooves[Math.floor(random() * song.grooves.length)]!;
    // Small differences per strike, the same in every round: like a hand that has found its movement.
    const touch = Array.from({ length: LOOP }, () => [random(), random()] as const);
    const alive = (note: Note): Note => {
        const [loud, time] = touch[(note.at + note.voice.length * 7) % LOOP]!;
        return { ...note, gain: Math.min(1, note.gain * (0.88 + loud * 0.2)), late: (note.late ?? 0) + (song.late[note.voice] ?? 0) / 1000 + (time - 0.5) * 0.006 };
    };
    const hand = handNotes(sheet, song.hand).map(alive);
    const bass = bassNotes(sheet).map(alive);
    const tunes = sheet.tunes.map((tune) => tune.map(([at, pitch, length], index) => alive({ voice: song.tune.voice, at, pitch, length, gain: song.tune.gain * (index === 0 || length > 4 ? 1 : 0.86) })));
    const reply = sheet.reply.map(([at, pitch, length]) => alive({ voice: song.reply.voice, at, pitch, length, gain: song.reply.gain }));
    const [kick, snare, hat, ghosts, extra] = ([['kick', groove.kick], ['snare', groove.snare], ['hat', groove.hat], ['snare', groove.ghosts], ['hat', groove.extra]] as const).map(([voice, lines]) => drumNotes(voice, lines).map(alive)) as [Note[], Note[], Note[], Note[], Note[]];
    const more = groove.more ? drumNotes(groove.more.voice, groove.more.line).map(alive) : [];

    return ({ energy, bar, bars }: BarPlan) => {
        const form = formOf(Math.max(1, Math.floor(bars / BARS)));
        const index = Math.min(form.length - 1, Math.floor(bar / BARS));
        const part = form[index]!;
        const place = bar % BARS;
        const here = (notes: Note[]) => notes.filter(({ at }) => Math.floor(at / STEPS) === place).map((note) => ({ ...note, at: note.at % STEPS }));
        const beat = part !== 'intro' && part !== 'break';
        const last = part === 'rest' && place === BARS - 1;
        const tune = tunes[index % 2]!;

        const under = [0, 1].flatMap((half): Note[] => {
            const chord = sheet.chords[place * 2 + half]!;
            if (half === 1 && chord === sheet.chords[place * 2]) return [];
            const whole = chord === sheet.chords[place * 2 + 1];
            return chord.tones.map((pitch) => ({ voice: 'pad', at: half * 8, pitch, length: whole && half === 0 ? 16 : 8, gain: song.pad * (energy === 0 ? 1.2 : part === 'break' || part === 'intro' ? 1 : 0.8) }));
        });
        const notes = song.rain ? [...under, { ...hit('rain', 0, song.rain), length: STEPS }] : under;
        // Nothing going on: only the first strike of the hand, and of the tune what lasts long.
        if (energy === 0) return [...notes, ...here(hand).filter(({ at }) => at < (song.hand.picks ? 8 : 1) || (at >= 8 && at < 9 && sheet.chords[place * 2] !== sheet.chords[place * 2 + 1])).map((note) => ({ ...note, length: 14, gain: Math.min(1, note.gain * 1.15) })), ...here(tune).filter(({ length }) => length > 4).map((note) => ({ ...note, voice: song.hand.voice, gain: note.gain * 0.8 }))];

        notes.push(...here(hand));
        if (beat) notes.push(...here(bass), ...(last ? here(kick).slice(0, 1) : here(kick)));
        if (energy === 1) return [...notes, ...(part === 'full' || part === 'break' ? here(tune).map((note) => ({ ...note, gain: note.gain * 0.7 })) : [])];

        if (beat && !last) notes.push(...here(snare), ...here(more));
        if (part !== 'intro') notes.push(...here(hat).filter(({ at }) => !last || at < 8));
        if (part !== 'rest' && (part !== 'intro' || place >= 2)) notes.push(...here(tune));
        if (energy === 2) return notes;

        if (beat && !last) notes.push(...here(ghosts), ...here(extra));
        if (index % 2 === 0 || part === 'break' || part === 'rest') notes.push(...here(reply));
        return notes;
    };
}
