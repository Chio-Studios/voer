import { rain, type Tone } from './tones.ts';

const SILENCE = 0.0001;
/** Lowest rate that Web Audio always allows, enough for movements. */
const SLOW_RATE = 8000;
/** Strings and keys have nothing left above 11 kHz, half the rate saves half the memory. */
const TONE_RATE = 22_050;
const RAIN_RATE = 32_000;
const RAIN_SECONDS = 9;

export const frequency = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

interface Shape {
    peak: number;
    attack: number;
    end: number;
}

/** Building blocks for sounds from Web Audio. Everything is created here, there are no recordings. */
export class Studio {
    readonly context: BaseAudioContext;
    /** Everything that should be heard ends up here. */
    readonly mix: AudioNode;
    private readonly noise: AudioBuffer;
    /** Length of a sixteenth in seconds, changes with the tempo. */
    step = 0.2;
    private readonly echoes: { delay: DelayNode; steps: number }[] = [];
    private readonly buffers = new Map<string, AudioBuffer>();
    /** Runs until the end instead of for one note, see `dispose`. */
    private readonly endless: AudioScheduledSourceNode[] = [];

    constructor(context: BaseAudioContext, mix: AudioNode) {
        this.context = context;
        this.mix = mix;
        this.noise = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
        const data = this.noise.getChannelData(0);
        for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1;
    }

    /** New tempo from a point in time on, the echoes follow. */
    setStep(step: number, at: number): void {
        if (Math.abs(step - this.step) < 0.0002) return;
        this.step = step;
        for (const { delay, steps } of this.echoes) delay.delayTime.setTargetAtTime(step * steps, at, 0.08);
    }

    envelope(at: number, { peak, attack, end }: Shape, target: AudioNode | AudioParam): GainNode {
        const gain = new GainNode(this.context, { gain: 0 });
        gain.gain.setValueAtTime(SILENCE, at);
        gain.gain.exponentialRampToValueAtTime(Math.max(SILENCE, peak), at + attack);
        gain.gain.exponentialRampToValueAtTime(SILENCE, end);
        if (target instanceof AudioParam) gain.connect(target);
        else gain.connect(target);
        return gain;
    }

    /** Holds the note until `end` and then lets go quickly. */
    held(at: number, { peak, attack, end }: Shape, target: AudioNode): GainNode {
        const gain = new GainNode(this.context, { gain: 0 });
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(peak, at + attack);
        gain.gain.setTargetAtTime(peak * 0.75, at + attack, 0.4);
        gain.gain.setTargetAtTime(0, Math.max(at + attack, end - 0.04), 0.015);
        gain.connect(target);
        return gain;
    }

    /** Fades in and out slowly, so that chords flow into each other. */
    swell(at: number, { peak, attack, end }: Shape, target: AudioNode): GainNode {
        const gain = new GainNode(this.context, { gain: 0 });
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(peak, at + attack);
        gain.gain.setValueAtTime(peak, Math.max(at + attack, end - attack));
        gain.gain.linearRampToValueAtTime(0, Math.max(at + attack, end - attack) + attack);
        gain.connect(target);
        return gain;
    }

    tone(at: number, end: number, options: OscillatorOptions, target: AudioNode): OscillatorNode {
        const tone = new OscillatorNode(this.context, options);
        tone.connect(target);
        tone.start(at);
        tone.stop(end + 0.08);
        return tone;
    }

    hiss(at: number, gain: number, length: number, filter: BiquadFilterOptions): void {
        const source = new AudioBufferSourceNode(this.context, { buffer: this.noise, loop: true });
        source.connect(this.filter(filter, this.envelope(at, { peak: gain, attack: 0.002, end: at + length }, this.mix)));
        source.start(at, Math.random());
        source.stop(at + length + 0.05);
    }

    drum(at: number, { gain, from, to, fall, length }: { gain: number; from: number; to: number; fall: number; length: number }): void {
        const drum = this.tone(at, at + length, { frequency: from }, this.envelope(at, { peak: gain, attack: 0.003, end: at + length }, this.mix));
        drum.frequency.setValueAtTime(from, at);
        drum.frequency.exponentialRampToValueAtTime(to, at + fall);
    }

    filter(options: BiquadFilterOptions, target: AudioNode): BiquadFilterNode {
        const filter = new BiquadFilterNode(this.context, options);
        filter.connect(target);
        return filter;
    }

    gain(value: number, target: AudioNode): GainNode {
        const gain = new GainNode(this.context, { gain: value });
        gain.connect(target);
        return gain;
    }

    /** `steps`: distance in sixteenths. */
    echo(steps: number, amount: number, again = 0.38, target: AudioNode = this.mix): GainNode {
        const input = new GainNode(this.context, { gain: amount });
        const delay = new DelayNode(this.context, { delayTime: steps * this.step, maxDelayTime: 2 });
        this.echoes.push({ delay, steps });
        const back = new GainNode(this.context, { gain: again });
        input.connect(delay).connect(back).connect(delay);
        delay.connect(target);
        return input;
    }

    /** Distortion with a modeled guitar cabinet: damped at the top, lean at the bottom. */
    amplifier(drive: number, level: number, bright: number): AudioNode {
        const curve = Float32Array.from({ length: 2049 }, (_, index) => Math.tanh((index / 1024 - 1) * drive));
        const box = this.filter({ type: 'lowpass', frequency: bright, Q: 0.6 }, this.gain(level, this.mix));
        const body = this.filter({ type: 'peaking', frequency: 750, Q: 0.8, gain: 4 }, box);
        const shaper = new WaveShaperNode(this.context, { curve, oversample: '4x' });
        shaper.connect(body);
        return this.filter({ type: 'highpass', frequency: 90 }, shaper);
    }

    /** -1 is left, 1 is right. */
    pan(value: number, target: AudioNode): StereoPannerNode {
        const panner = new StereoPannerNode(this.context, { pan: value });
        panner.connect(target);
        return panner;
    }

    /** Lets a value swing around its current one. Slow ones are computed per block, per sample would cost several times as much. */
    sway(param: AudioParam, perSecond: number, depth: number, rate: AutomationRate = 'k-rate'): void {
        param.automationRate = rate;
        const swing = new OscillatorNode(this.context, { frequency: perSecond });
        swing.connect(new GainNode(this.context, { gain: depth })).connect(param);
        this.run(swing);
    }

    /** Reverb of a room that does not exist: noise that fades and gets darker. Computed once and played later on the right, which is as wide as two reverbs at half the cost. */
    room(seconds: number, damping: number, target: AudioNode): AudioNode {
        const { sampleRate } = this.context;
        const before = Math.round(0.014 * sampleRate);
        const length = Math.round(seconds * sampleRate);
        const buffer = this.context.createBuffer(1, before + length, sampleRate);
        const data = buffer.getChannelData(0);
        let last = 0;
        for (let index = 0; index < length; index++) {
            const progress = index / length;
            last += (Math.random() * 2 - 1 - last) * (1 - damping * (0.55 + 0.45 * progress));
            data[before + index] = last * Math.exp(-6.9 * progress) * Math.min(1, index / 200);
        }
        const room = new ConvolverNode(this.context, { buffer });
        const sides = new ChannelMergerNode(this.context, { numberOfInputs: 2 });
        room.connect(sides, 0, 0);
        room.connect(new DelayNode(this.context, { delayTime: 0.017 })).connect(sides, 0, 1);
        sides.connect(target);
        // Low notes in the reverb only make it muddy.
        return this.filter({ type: 'highpass', frequency: 220, Q: 0.5, channelCount: 1, channelCountMode: 'explicit' }, room);
    }

    /** Makes one voice sound like several, as in old string machines: itself in the middle and two copies, slightly late and wavering, one per side. */
    ensemble(target: AudioNode): AudioNode {
        const sides = new ChannelMergerNode(this.context, { numberOfInputs: 2 });
        sides.connect(this.gain(0.55, target));
        const input = new GainNode(this.context, { channelCount: 1, channelCountMode: 'explicit' });
        input.connect(this.gain(0.6, target));
        for (const [side, late, perSecond] of [[0, 0.009, 0.53], [1, 0.014, 0.71]] as const) {
            const delay = new DelayNode(this.context, { delayTime: late, maxDelayTime: 0.05 });
            this.sway(delay.delayTime, perSecond, 0.0011, 'a-rate');
            input.connect(delay).connect(sides, 0, side);
        }
        return input;
    }

    /** Old cassette: everything wavers in pitch together by up to `cents`, and loud parts are rounded off. */
    tape(cents: number, target: AudioNode): AudioNode {
        const curve = Float32Array.from({ length: 1025 }, (_, index) => Math.tanh((index / 512 - 1) * 1.6) / 1.6);
        const shaper = new WaveShaperNode(this.context, { curve });
        shaper.connect(target);
        const delay = new DelayNode(this.context, { delayTime: 0.012, maxDelayTime: 0.05 });
        delay.connect(shaper);
        // All swings in one loop, whole rounds in ten seconds each. The faster one is, the shorter its way for the same change in pitch.
        const swings = this.context.createBuffer(1, 10 * SLOW_RATE, SLOW_RATE);
        const way = swings.getChannelData(0);
        for (const [rounds, share] of [[3, 0.5], [8, 0.35], [57, 0.15]] as const) {
            const pace = (2 * Math.PI * rounds) / 10;
            for (let index = 0; index < way.length; index++) way[index]! += (Math.sin((pace * index) / SLOW_RATE) * cents * share * Math.LN2) / 1200 / pace;
        }
        const source = new AudioBufferSourceNode(this.context, { buffer: swings, loop: true });
        source.connect(delay.delayTime);
        this.run(source);
        return delay;
    }

    /** Plays a computed strike. Without `end` it rings out, otherwise it is damped there. */
    strike(at: number, { tone, name, pitch, gain, end }: { tone: Tone; name: string; pitch?: number; gain: number; end?: number }, target: AudioNode): void {
        // One computed pitch serves its neighbors too, a semitone up or down cannot be told apart.
        const base = pitch === undefined ? undefined : Math.round(pitch / 3) * 3;
        const buffer = this.kept(`${name} ${base ?? ''}`, () => [tone(base === undefined ? this.context.sampleRate : TONE_RATE, frequency(base ?? 69))], base === undefined ? this.context.sampleRate : TONE_RATE);
        const source = new AudioBufferSourceNode(this.context, { buffer, playbackRate: pitch === undefined ? 1 : 2 ** ((pitch - base!) / 12) });
        const level = this.gain(gain, target);
        source.connect(level);
        source.start(at);
        if (end === undefined) return;
        level.gain.setValueAtTime(gain, at);
        level.gain.setTargetAtTime(0, end, 0.05);
        source.stop(end + 0.35);
    }

    /** A piece of the rain. The pieces overlap, so it ends by itself when no new one comes. */
    rain(at: number, end: number, gain: number): void {
        const buffer = this.kept('rain', () => rain(RAIN_RATE, RAIN_SECONDS), RAIN_RATE);
        const source = new AudioBufferSourceNode(this.context, { buffer, loop: true });
        source.connect(this.swell(at, { peak: gain, attack: 0.8, end: end + 0.8 }, this.mix));
        source.start(at, at % RAIN_SECONDS);
        source.stop(end + 0.9);
    }

    private kept(name: string, compute: () => Float32Array[], rate: number): AudioBuffer {
        const known = this.buffers.get(name);
        if (known) return known;
        const sides = compute();
        const buffer = this.context.createBuffer(sides.length, sides[0]!.length, rate);
        sides.forEach((data, side) => buffer.getChannelData(side).set(data));
        this.buffers.set(name, buffer);
        return buffer;
    }

    private run(source: AudioScheduledSourceNode): void {
        source.start();
        this.endless.push(source);
    }

    /** Ends everything that keeps running by itself, otherwise it would cost power forever. */
    dispose(): void {
        for (const source of this.endless.splice(0)) {
            source.stop();
            source.disconnect();
        }
    }
}
