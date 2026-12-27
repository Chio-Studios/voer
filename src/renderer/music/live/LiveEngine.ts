import { Composer, STEPS, stepSeconds, swung, type Energy, type Motif, type Note } from './score.ts';
import { Studio } from './Studio.ts';
import type { Instruments, Style } from './styles.ts';

const AHEAD = 0.35;
const LOOK = 90;
const FADE = 0.6;
/** At most one note per eighth, otherwise fast typing becomes noise. */
const TOUCH_STEPS = 2;

/** Plays the notes of a style with Web Audio. */
export class LiveEngine {
    private readonly context: BaseAudioContext;
    private readonly style: Style;
    private readonly composer: Composer;
    private readonly studio: Studio;
    private readonly output: GainNode;
    private readonly warmth: BiquadFilterNode;
    private readonly instruments: Instruments;
    private energy: Energy | undefined;
    private barAt = 0;
    private tone = 1;
    /** Name of the variation currently playing. */
    variant = '';
    private touchedAt = 0;
    private timer: ReturnType<typeof setInterval> | undefined;

    constructor(context: BaseAudioContext, style: Style, seed: number) {
        this.context = context;
        this.style = style;
        this.composer = new Composer(style.score, seed);
        this.output = new GainNode(context, { gain: 0 });
        this.warmth = new BiquadFilterNode(context, { type: 'lowpass', frequency: style.brightness[0], Q: 0.4 });
        const glue = new DynamicsCompressorNode(context, { threshold: -16, ratio: 3, attack: 0.012, release: 0.22 });
        this.warmth.connect(glue).connect(this.output).connect(context.destination);
        this.studio = new Studio(context, this.warmth);
        this.instruments = style.instruments(this.studio);
    }

    /** Starts from the beginning or again after a pause. */
    start(volume: number): void {
        this.barAt = this.context.currentTime + 0.08;
        this.setVolume(volume);
        clearInterval(this.timer);
        this.timer = setInterval(() => this.fill(this.context.currentTime + AHEAD), LOOK);
        this.fill(this.barAt + AHEAD);
    }

    /** Fades out; the answer is after how many milliseconds it is quiet. */
    stop(): number {
        clearInterval(this.timer);
        this.output.gain.setTargetAtTime(0, this.context.currentTime, FADE / 4);
        return FADE * 1000;
    }

    /** After that this instance is used up. */
    dispose(): void {
        clearInterval(this.timer);
        this.studio.dispose();
        this.output.disconnect();
    }

    setVolume(volume: number): void {
        this.output.gain.setTargetAtTime(volume * this.style.level, this.context.currentTime, 0.12);
    }

    /** Applies from the next bar on. */
    setEnergy(energy: Energy): void {
        if (energy === this.energy) return;
        this.energy = energy;
        this.brighten(this.context.currentTime);
    }

    private brighten(at: number): void {
        const [base, more] = this.style.brightness;
        this.warmth.frequency.setTargetAtTime((base + (this.energy ?? 0) * more) * this.tone, at, 1.5);
    }

    /** Another variation from the next bar on. */
    skip(): void {
        this.composer.skip();
    }

    touch(): void {
        const at = this.nextStep(TOUCH_STEPS);
        if (at <= this.touchedAt) return;
        this.touchedAt = at;
        this.sound(at, { voice: 'lead', at: 0, pitch: this.composer.wander() + this.composer.shift, length: 3, gain: this.style.score.motifs.asks[0]!.gain * 0.5 });
    }

    play(kind: Motif): void {
        const start = this.nextStep(4);
        for (const note of this.style.score.motifs[kind]) this.sound(start + note.at * this.studio.step, note.pitch ? { ...note, pitch: note.pitch + this.composer.shift } : note);
    }

    /** Writes all bars that begin before then. */
    fill(until: number): void {
        while (this.barAt < until) {
            const { notes, beatsPerMinute, swing, tone, variant } = this.composer.nextBar(this.energy ?? 0);
            this.studio.setStep(stepSeconds(beatsPerMinute), this.barAt);
            if (tone !== this.tone) {
                this.tone = tone;
                this.brighten(this.barAt);
            }
            this.variant = variant;
            for (const note of notes) this.sound(this.barAt + swung(note.at, swing) * this.studio.step, note);
            this.barAt += STEPS * this.studio.step;
        }
    }

    private nextStep(steps: number): number {
        const grid = steps * this.studio.step;
        const now = this.context.currentTime + 0.02;
        return this.barAt - Math.floor((this.barAt - now) / grid) * grid;
    }

    private sound(at: number, note: Note): void {
        this.instruments[note.voice]?.(Math.max(this.context.currentTime, at + (note.late ?? 0)), note);
    }
}
