import type { Instruments } from '../styles.ts';
import { frequency, type Studio } from '../Studio.ts';
import * as tones from '../tones.ts';

/** Bends off again before the end only on a guitar string or a key, everything else rings out by itself. */
const RELEASE = 0.12;

export function lofiInstruments(studio: Studio): Instruments {
    const tape = studio.tape(6, studio.mix);
    const hall = studio.room(1.1, 0.62, studio.gain(0.4, tape));

    // Everything that gives way to the bass drum.
    const chords = studio.gain(1, tape);
    chords.connect(studio.gain(0.5, hall));
    const forkPan = studio.pan(0, chords);
    studio.sway(forkPan.pan, 0.9, 0.3);
    const wide = studio.ensemble(forkPan);
    const bed = studio.filter({ type: 'lowpass', frequency: 900, Q: 0.4 }, studio.ensemble(chords));

    const front = studio.gain(1, tape);
    front.connect(studio.gain(0.8, hall));
    const echo = studio.echo(3, 0.24, 0.3, studio.pan(0.5, front));
    const [left, right] = [studio.pan(-0.45, front), studio.pan(0.5, front)];

    const drums = studio.gain(1, tape);
    const snares = studio.pan(-0.06, drums);
    snares.connect(studio.gain(0.3, hall));
    const hats = studio.pan(0.3, drums);
    hats.connect(studio.gain(0.6, hall));

    const pitched = (tone: tones.Tone, name: string, level: number, target: AudioNode) => (at: number, { pitch, length, gain }: { pitch: number; length: number; gain: number }) => studio.strike(at, { tone, name, pitch, gain: gain * level, end: at + length * studio.step + RELEASE }, target);
    const struck = (tone: tones.Tone, name: string, level: number, target: AudioNode) => (at: number, { gain }: { gain: number }) => studio.strike(at, { tone, name, gain: gain * level }, target);

    const softKeys = pitched(tones.softFork, 'soft fork', 0.14, wide);
    const hardKeys = pitched(tones.hardFork, 'hard fork', 0.14, wide);
    const lead = pitched(tones.hardFork, 'hard fork', 0.36, left);
    const guitar = pitched(tones.nylon, 'nylon', 0.44, right);
    const guitarTune = pitched(tones.nylon, 'nylon', 0.6, left);
    const kick = struck(tones.kick, 'kick', 0.5, drums);
    const closed = struck(tones.closedHat, 'closed hat', 0.15, hats);
    const open = struck(tones.openHat, 'open hat', 0.1, hats);

    return {
        // Two saws would be too sharp for a bed, the filter and the ensemble turn one into strings.
        pad: (at, { pitch, length, gain }) => {
            const end = at + length * studio.step + 0.9;
            studio.tone(at, end, { type: 'sawtooth', frequency: frequency(pitch), detune: pitch % 2 === 0 ? -4 : 4 }, studio.swell(at, { peak: gain * 0.048, attack: 0.9, end }, bed));
        },
        keys: (at, note) => (note.gain > 0.55 ? hardKeys : softKeys)(at, note),
        felt: pitched(tones.felt, 'felt', 0.3, right),
        guitar: (at, note) => (note.pitch > 66 ? guitarTune : guitar)(at, note),
        lead: (at, note) => {
            lead(at, note);
            studio.strike(at, { tone: tones.hardFork, name: 'hard fork', pitch: note.pitch, gain: note.gain * 0.3, end: at + note.length * studio.step + RELEASE }, echo);
        },
        arp: (at, note) => {
            studio.strike(at, { tone: tones.vibraphone, name: 'vibraphone', pitch: note.pitch, gain: note.gain * 0.22, end: at + note.length * studio.step + 0.7 }, right);
        },
        bass: pitched(tones.upright, 'upright', 0.42, tape),
        kick: (at, note) => {
            kick(at, note);
            // The chords briefly make room for the bass drum, which creates the typical breathing.
            chords.gain.setTargetAtTime(0.7, at, 0.012);
            chords.gain.setTargetAtTime(1, at + 0.09, 0.13);
        },
        snare: struck(tones.snare, 'snare', 0.42, snares),
        rim: struck(tones.rim, 'rim', 0.24, snares),
        brush: struck(tones.brush, 'brush', 0.2, snares),
        hat: (at, note) => (note.at === 14 && note.gain > 0.3 ? open : closed)(at, note),
        rain: (at, { length, gain }) => studio.rain(at, at + length * studio.step, gain * 0.8),
    };
}
