const SILENCE = 0.0001;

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
    echo(steps: number, amount: number, again = 0.38): GainNode {
        const input = new GainNode(this.context, { gain: amount });
        const delay = new DelayNode(this.context, { delayTime: steps * this.step, maxDelayTime: 2 });
        this.echoes.push({ delay, steps });
        const back = new GainNode(this.context, { gain: again });
        input.connect(delay).connect(back).connect(delay);
        delay.connect(this.mix);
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
}
