import type { Sounds } from '../lib/sound.ts';
import type { Find } from './finds.ts';
import { BEATS, UNFOLD } from './timeline.ts';

/** D major with its ninth, open and wide. Until the burst the third is missing, it is the light that goes on. */
const PAD = [73.42, 110, 146.83, 220, 329.63];
const BURST = [36.71, 73.42, 110, 146.83, 220, 293.66, 369.99, 440, 659.25];
/** One tone per ring and step, any order of finds is a melody. */
const TONES = [[587.33, 659.25, 880], [739.99, 880, 987.77], [1174.66, 1318.51, 1479.98]];
const WAITING = 440;
const ROOM_SECONDS = 3.4;
const LEAST_GAP = 0.05;
const MOST_LANDINGS = 14;
/** The pad while it waits and right before the burst. */
const CALM = 0.05;
const FULL = 0.07;
/** Seconds, a little more than the intro ever waits. */
const LONGEST_WAIT = 70;

/** The soundtrack of the intro, planned ahead on the clock of the sound card and mixed in stereo. */
export class Score {
    private readonly context: AudioContext;
    private readonly out: GainNode;
    private readonly dry: GainNode;
    private readonly room: GainNode;
    private readonly sounds: Sounds;
    private readonly swell: { filter: BiquadFilterNode; gain: GainNode };
    private readonly timers: ReturnType<typeof setTimeout>[] = [];
    private readonly noise: AudioBuffer;
    private readonly pad: OscillatorNode[] = [];

    /** `undefined` if sound is off or not available. */
    static start(sounds: Sounds): Score | undefined {
        return sounds.ensureReady(true) && sounds.ctx ? new Score(sounds, sounds.ctx) : undefined;
    }

    private constructor(sounds: Sounds, context: AudioContext) {
        this.sounds = sounds;
        this.context = context;
        this.noise = this.makeNoise(2, () => 1);
        this.out = context.createGain();
        this.out.gain.value = 0.8;
        this.out.connect(sounds.synth.limiter ?? context.destination);
        this.dry = context.createGain();
        this.dry.connect(this.out);
        this.room = context.createGain();
        const hall = context.createConvolver();
        hall.buffer = this.makeNoise(ROOM_SECONDS, (share) => (1 - share) ** 3.2 * Math.min(1, share * 60));
        this.room.connect(hall).connect(this.out);
        this.swell = this.playPad();
        this.opening();
    }

    private makeNoise(seconds: number, shape: (share: number) => number): AudioBuffer {
        const length = Math.round(seconds * this.context.sampleRate);
        const buffer = this.context.createBuffer(2, length, this.context.sampleRate);
        for (const channel of [0, 1]) {
            const data = buffer.getChannelData(channel);
            for (let index = 0; index < length; index++) data[index] = (Math.random() * 2 - 1) * shape(index / length);
        }
        return buffer;
    }

    /** Attack, peak and decay; `wet` says how much of it is heard in the hall. */
    private voice(at: number, { peak, attack, end, pan = 0, wet = 0.4 }: { peak: number; attack: number; end: number; pan?: number; wet?: number }): GainNode {
        const gain = this.context.createGain();
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(peak, at + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + end);
        const place = this.context.createStereoPanner();
        place.pan.value = pan;
        const send = this.context.createGain();
        send.gain.value = wet;
        gain.connect(place);
        place.connect(this.dry);
        place.connect(send).connect(this.room);
        return gain;
    }

    private tone(at: number, end: number, frequency: number, type: OscillatorType, target: AudioNode, detune = 0): OscillatorNode {
        const tone = this.context.createOscillator();
        tone.type = type;
        tone.frequency.value = frequency;
        tone.detune.value = detune;
        tone.connect(target);
        tone.start(at);
        tone.stop(at + end + 0.05);
        return tone;
    }

    private hiss(at: number, end: number, target: AudioNode, type: BiquadFilterType, from: number, to: number, q = 1): void {
        const source = this.context.createBufferSource();
        source.buffer = this.noise;
        source.loop = true;
        const filter = this.context.createBiquadFilter();
        filter.type = type;
        filter.Q.value = q;
        filter.frequency.setValueAtTime(from, at);
        filter.frequency.exponentialRampToValueAtTime(to, at + end);
        source.connect(filter).connect(target);
        source.start(at);
        source.stop(at + end + 0.05);
    }

    /** Lies below everything and holds as long as the instrument has to wait. */
    private playPad(): { filter: BiquadFilterNode; gain: GainNode } {
        const { context } = this;
        const now = context.currentTime;
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 1.4;
        filter.frequency.setValueAtTime(110, now);
        filter.frequency.exponentialRampToValueAtTime(420, now + 1.4);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(CALM, now + 1.3);
        filter.connect(gain);
        gain.connect(this.dry);
        const send = context.createGain();
        send.gain.value = 0.25;
        gain.connect(send).connect(this.room);
        PAD.forEach((frequency, index) => {
            for (const detune of [-7, 6]) this.pad.push(this.tone(now, LONGEST_WAIT, frequency, 'sawtooth', filter, detune + index));
        });
        this.pad.push(this.tone(now, LONGEST_WAIT, 36.71, 'sine', gain));
        return { filter, gain };
    }

    private glass(at: number, frequency: number, pan: number, peak = 0.06): void {
        const end = 1.5;
        this.tone(at, end, frequency, 'sine', this.voice(at, { peak, attack: 0.004, end, pan, wet: 0.9 }));
        this.tone(at, 0.5, frequency * 2.76, 'sine', this.voice(at, { peak: peak * 0.3, attack: 0.002, end: 0.5, pan, wet: 0.9 }));
    }

    private tick(at: number, pan: number, peak = 0.05, frequency = 3200): void {
        this.hiss(at, 0.03, this.voice(at, { peak, attack: 0.001, end: 0.03, pan, wet: 0.25 }), 'bandpass', frequency, frequency * 0.7, 4);
    }

    /** Eyes, horizon, rings and letters. */
    private opening(): void {
        const at = (beat: number) => this.context.currentTime + beat / 1000;
        this.hiss(at(BEATS.horizon), 0.7, this.voice(at(BEATS.horizon), { peak: 0.05, attack: 0.3, end: 0.7, wet: 0.7 }), 'bandpass', 400, 5200, 1.2);
        this.glass(at(BEATS.eyes), 1174.66, -0.35, 0.09);
        this.glass(at(BEATS.eyes + 70), 1760, 0.35, 0.07);
        this.tick(at(BEATS.blink), -0.2, 0.09, 2100);
        this.tick(at(BEATS.blink + 120), 0.2, 0.09, 2700);
        // The scale snaps in, faster and faster, once around the head.
        for (let mark = 0; mark < 18; mark++) {
            const share = mark / 18;
            this.tick(at(BEATS.rings + 640 * (1 - (1 - share) ** 1.6)), Math.sin(share * Math.PI * 2) * 0.8, 0.035, 2400 + share * 2600);
        }
        const sign = at(BEATS.sign);
        this.tone(sign, 1.4, 146.83, 'triangle', this.voice(sign, { peak: 0.09, attack: 0.3, end: 1.4, wet: 0.8 }));
        this.hiss(at(BEATS.change), 0.5, this.voice(at(BEATS.change), { peak: 0.045, attack: 0.25, end: 0.5, wet: 0.6 }), 'bandpass', 900, 4200, 1.5);
        [293.66, 440, 587.33].forEach((frequency, index) => {
            const start = at(BEATS.letters + index * 90);
            const voice = this.voice(start, { peak: 0.05, attack: 0.25, end: 1.3, pan: (index - 1) * 0.4, wet: 0.8 });
            this.tone(start, 1.3, frequency, 'triangle', voice);
        });
    }

    /** Everything from the beam on, as soon as it is known what it finds. */
    sweep(finds: Find[], from: number): void {
        const { context, swell } = this;
        const at = (beat: number) => context.currentTime + Math.max(0, beat - from) / 1000;
        const [start, burst] = [at(BEATS.sweep), at(BEATS.burst)];
        swell.filter.frequency.cancelScheduledValues(start);
        swell.filter.frequency.setValueAtTime(420, start);
        swell.filter.frequency.exponentialRampToValueAtTime(1700, burst - 0.2);
        swell.gain.gain.cancelScheduledValues(start);
        swell.gain.gain.setValueAtTime(CALM, start);
        swell.gain.gain.exponentialRampToValueAtTime(FULL, burst - 0.22);
        // A breath of silence, the burst gets its weight from it.
        swell.gain.gain.exponentialRampToValueAtTime(0.0001, burst - 0.1);
        for (const tone of this.pad) tone.stop(burst);
        this.beam(start, at(BEATS.sweepEnd));
        this.pulse(start, burst - 0.12);
        this.hiss(at(BEATS.charge - 500), 0.76, this.voice(at(BEATS.charge - 500), { peak: 0.06, attack: 0.72, end: 0.77, wet: 0.1 }), 'highpass', 500, 7000);

        let last = -Infinity;
        for (const find of finds) {
            const when = at(find.litAt);
            if (when - last < (find.isWaiting ? 0 : LEAST_GAP) || find.isQuiet) continue;
            last = when;
            const pan = Math.cos(find.angle) * 0.85;
            const tones = TONES[find.ring] ?? [];
            this.glass(when, find.isWaiting ? WAITING : (tones[Math.round(find.litAt) % tones.length] ?? 880), pan, find.isWaiting ? 0.12 : 0.07);
            if (find.isWaiting) this.glass(when + 0.09, WAITING * 1.06, pan, 0.07);
            this.tick(when, pan, 0.05);
        }
        this.burst(burst);
        const own = finds.filter((find) => !find.isQuiet);
        const every = Math.max(1, Math.ceil(own.length / MOST_LANDINGS));
        own.filter((_, index) => index % every === 0).forEach((find) => this.tick(at(find.goAt + UNFOLD * 0.86), Math.cos(find.angle) * 0.7, 0.045, 1500));
        this.timers.push(setTimeout(() => this.sounds.play('click', 0.9), Math.max(0, BEATS.landed - from)));
    }

    /** The beam is heard where it is: once around the head. */
    private beam(from: number, to: number): void {
        const place = this.context.createStereoPanner();
        const curve = Float32Array.from({ length: 64 }, (_, index) => Math.sin((index / 63) * Math.PI * 2) * 0.95);
        place.pan.setValueCurveAtTime(curve, from, to - from);
        const gain = this.context.createGain();
        gain.gain.setValueAtTime(0.0001, from);
        gain.gain.exponentialRampToValueAtTime(0.05, from + 0.15);
        gain.gain.setValueAtTime(0.05, to - 0.2);
        gain.gain.exponentialRampToValueAtTime(0.0001, to + 0.1);
        gain.connect(place).connect(this.dry);
        place.connect(this.room);
        this.hiss(from, to - from + 0.1, gain, 'bandpass', 900, 2600, 6);
    }

    /** Low sixteenths that push towards the burst. */
    private pulse(from: number, to: number): void {
        const steps = 14;
        for (let step = 0; step < steps; step++) {
            const at = from + ((to - from - 0.1) * step) / steps;
            const share = step / steps;
            const filter = this.context.createBiquadFilter();
            filter.type = 'lowpass';
            filter.Q.value = 6;
            filter.frequency.setValueAtTime(260 + share * 1500, at);
            filter.frequency.exponentialRampToValueAtTime(110, at + 0.11);
            filter.connect(this.voice(at, { peak: 0.035 + share * 0.05, attack: 0.004, end: 0.12, wet: 0.12 }));
            this.tone(at, 0.12, step % 4 === 3 ? 110 : 73.42, 'sawtooth', filter);
        }
    }

    private burst(at: number): void {
        const { context } = this;
        const thump = this.tone(at, 1.7, 110, 'sine', this.voice(at, { peak: 0.85, attack: 0.004, end: 1.7, wet: 0.1 }));
        thump.frequency.setValueAtTime(130, at);
        thump.frequency.exponentialRampToValueAtTime(33, at + 0.45);
        this.hiss(at, 1.6, this.voice(at, { peak: 0.22, attack: 0.004, end: 1.6, wet: 0.6 }), 'lowpass', 7000, 180);
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 0.8;
        filter.frequency.setValueAtTime(5200, at);
        filter.frequency.exponentialRampToValueAtTime(700, at + 3.4);
        const chord = this.voice(at, { peak: 0.27, attack: 0.015, end: 5.2, wet: 0.7 });
        filter.connect(chord);
        BURST.forEach((frequency, index) => {
            for (const detune of [-9, 8]) this.tone(at, 5.2, frequency, 'sawtooth', filter, detune + (index % 3));
        });
        [1174.66, 1479.98, 1760, 2349.32].forEach((frequency, index) => this.glass(at + 0.12 + index * 0.09, frequency, index % 2 ? 0.6 : -0.6, 0.05));
    }

    /** Whoever cuts it short does not want to hear the rest either. */
    fade(seconds: number): void {
        for (const timer of this.timers) clearTimeout(timer);
        this.out.gain.setTargetAtTime(0, this.context.currentTime, seconds / 3);
        setTimeout(() => this.out.disconnect(), seconds * 1000 + 200);
    }
}
