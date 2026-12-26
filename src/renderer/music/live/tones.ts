import { randomFrom } from './score.ts';

/** Computes single strikes of instruments as plain samples. Knows no Web Audio: whoever plays them, computes them once and keeps them. */
export type Tone = (rate: number, frequency: number) => Float32Array;

/** Frequency, loudness and after how many seconds it has faded to about a third. */
type Mode = [frequency: number, gain: number, ring: number];

const TAU = 2 * Math.PI;
const samples = (rate: number, seconds: number) => new Float32Array(Math.round(rate * seconds));

/** Everything that swings after a strike is a sum of fading sines, computed without a single call to `sin` per sample. */
function ring(out: Float32Array, rate: number, modes: Mode[]): Float32Array {
    for (const [frequency, gain, seconds] of modes) {
        if (frequency > rate * 0.45) continue;
        const fade = Math.exp(-1 / (seconds * rate));
        const turn = 2 * fade * Math.cos((TAU * frequency) / rate);
        let before = 0;
        let now = gain * Math.sin((TAU * frequency) / rate);
        for (let index = 1; index < out.length; index++) {
            out[index]! += now;
            [before, now] = [now, turn * now - fade * fade * before];
        }
    }
    return out;
}

/** Adds noise that fades, only between two frequencies. */
function rustle(out: Float32Array, rate: number, { low, high, gain, attack = 0.001, seconds, seed }: { low: number; high: number; gain: number; attack?: number; seconds: number; seed: number }): Float32Array {
    const random = randomFrom(seed);
    const [open, close] = [1 - Math.exp((-TAU * high) / rate), 1 - Math.exp((-TAU * low) / rate)];
    let [first, second, bottom] = [0, 0, 0];
    for (let index = 0; index < out.length; index++) {
        const time = index / rate;
        first += (random() * 2 - 1 - first) * open;
        second += (first - second) * open;
        bottom += (second - bottom) * close;
        out[index]! += (second - bottom) * gain * Math.min(1, time / attack) * Math.exp(-time / seconds);
    }
    return out;
}

/** Same loudness for all, without a click at the start and at the end. */
function finish(out: Float32Array, rate: number, attack: number): Float32Array {
    let peak = 0;
    for (const value of out) peak = Math.max(peak, Math.abs(value));
    const [rise, fall] = [attack * rate, 0.03 * rate];
    return out.map((value, index) => (value / (peak || 1)) * Math.min(1, index / rise, (out.length - 1 - index) / fall));
}

/** Electric piano: a tuning fork in front of a pickup. Hard strikes bend the wave, which is the bark. */
const fork = (hard: boolean): Tone => (rate, frequency) => {
    const long = 1.5 * (220 / frequency) ** 0.4;
    const out = ring(samples(rate, 3), rate, [[frequency, 1, long], [frequency * 2, hard ? 0.42 : 0.24, long * 0.6], [frequency * 3, hard ? 0.3 : 0.14, long * 0.45], [frequency * 4.01, hard ? 0.2 : 0.09, long * 0.35], [frequency * 5.02, hard ? 0.12 : 0.04, long * 0.25], [frequency * 7.1, hard ? 0.2 : 0.12, 0.11], [frequency * 11.3, hard ? 0.08 : 0.04, 0.05]]);
    const bend = hard ? 0.34 : 0.14;
    for (let index = 0; index < out.length; index++) out[index] = out[index]! + bend * (out[index]! ** 2 - 0.5 * out[index]! ** 4);
    rustle(out, rate, { low: 120, high: 900, gain: 0.35, seconds: 0.012, seed: 5 });
    let base = 0;
    for (let index = 0; index < out.length; index++) out[index]! -= base += (out[index]! - base) * 0.004;
    return finish(out, rate, 0.003);
};
export const softFork = fork(false);
export const hardFork = fork(true);

/** Upright piano with a strip of felt between hammer and strings: two strings slightly apart, hardly any overtones, an audible hammer. */
export const felt: Tone = (rate, frequency) => {
    const modes = Array.from({ length: 9 }, (_, index): Mode[] => {
        const part = index + 1;
        const stretched = frequency * part * Math.sqrt(1 + 0.0005 * part * part);
        const gain = Math.exp(-0.42 * index) / part;
        const long = (1.9 * (261 / frequency) ** 0.5) / (1 + 0.55 * index);
        return [[stretched * 1.0004, gain * 0.6, long * 0.35], [stretched * 0.9995, gain * 0.4, long]];
    }).flat();
    const out = ring(samples(rate, 3), rate, modes);
    return finish(rustle(rustle(out, rate, { low: 60, high: 420, gain: 1.1, seconds: 0.03, seed: 3 }), rate, { low: 900, high: 2600, gain: 0.12, seconds: 0.012, seed: 4 }), rate, 0.004);
};

/** Karplus and Strong: a short rustle runs round a string and gets softer with every round. */
function string(rate: number, frequency: number, { seconds, ringing, soft, dark, place }: { seconds: number; ringing: number; soft: number; dark: number; place: number }): Float32Array {
    const random = randomFrom(Math.round(frequency * 10));
    const round = rate / frequency - soft;
    const whole = Math.floor(round);
    const rest = round - whole;
    const keep = 10 ** (-3 / (frequency * ringing));
    const pluck = new Float32Array(whole + 2);
    let last = 0;
    for (let index = 0; index < whole; index++) pluck[index] = last += (random() * 2 - 1 - last) * dark;
    // Where the finger plucks, some overtones cannot arise.
    const gap = Math.round(whole * place);
    const start = pluck.map((value, index) => value - pluck[(index - gap + whole) % whole]!);
    const out = samples(rate, seconds);
    for (let index = 0; index < out.length; index++) {
        const at = (back: number) => (index >= back ? out[index - back]! : 0);
        const now = at(whole) * (1 - rest) + at(whole + 1) * rest;
        const before = at(whole + 1) * (1 - rest) + at(whole + 2) * rest;
        out[index] = (index < whole ? start[index]! : 0) + keep * (now * (1 - soft) + before * soft);
    }
    return out;
}

/** Nylon guitar: the string plus the body, which answers low and briefly. */
export const nylon: Tone = (rate, frequency) => {
    const out = finish(string(rate, frequency, { seconds: 2.4, ringing: 3.2 * (196 / frequency) ** 0.4, soft: 0.42, dark: 0.34, place: 0.19 }), rate, 0.001);
    ring(out, rate, [[104, 0.16, 0.05], [208, 0.12, 0.04], [391, 0.05, 0.025]]);
    return finish(rustle(out, rate, { low: 1200, high: 3800, gain: 0.12, seconds: 0.006, seed: 6 }), rate, 0.002);
};

/** Double bass, plucked: round and dark, with the thump of the finger. */
export const upright: Tone = (rate, frequency) => {
    const out = finish(string(rate, frequency, { seconds: 2.2, ringing: 3.4, soft: 0.5, dark: 0.1, place: 0.24 }), rate, 0.001);
    ring(out, rate, [[frequency, 0.75, 0.75], [frequency * 2, 0.22, 0.4], [frequency * 3, 0.08, 0.2]]);
    return finish(rustle(out, rate, { low: 90, high: 700, gain: 0.5, seconds: 0.016, seed: 8 }), rate, 0.005);
};

export const vibraphone: Tone = (rate, frequency) => finish(ring(samples(rate, 3), rate, [[frequency, 1, 1.5], [frequency * 3.98, 0.2, 0.28], [frequency * 10.1, 0.05, 0.05]]), rate, 0.003);

export const kick: Tone = (rate) => {
    const out = samples(rate, 0.42);
    let phase = 0;
    for (let index = 0; index < out.length; index++) {
        const time = index / rate;
        phase += (TAU * (50 + 95 * Math.exp(-time / 0.022))) / rate;
        out[index] = Math.tanh(1.7 * Math.sin(phase) * Math.exp(-time / 0.11));
    }
    return finish(rustle(out, rate, { low: 250, high: 2400, gain: 3.2, seconds: 0.012, seed: 11 }), rate, 0.001);
};

/** Dampened with a cloth: the skin sounds deep and short, the wires rustle below it. */
export const snare: Tone = (rate) => {
    const out = ring(samples(rate, 0.5), rate, [[178, 0.5, 0.05], [287, 0.34, 0.035], [412, 0.16, 0.025]]);
    rustle(out, rate, { low: 700, high: 4200, gain: 2.8, seconds: 0.05, seed: 12 });
    rustle(out, rate, { low: 1500, high: 6500, gain: 0.55, attack: 0.006, seconds: 0.11, seed: 13 });
    return finish(out.map((value) => Math.tanh(value * 1.3)), rate, 0.0008);
};

/** Stick across the rim. */
export const rim: Tone = (rate) => finish(rustle(ring(samples(rate, 0.25), rate, [[392, 0.4, 0.018], [815, 0.6, 0.022], [1690, 0.5, 0.013], [2480, 0.25, 0.008]]), rate, { low: 800, high: 3500, gain: 0.5, seconds: 0.006, seed: 14 }), rate, 0.0008);

/** Brush that sweeps over the skin instead of hitting it. */
export const brush: Tone = (rate) => finish(rustle(samples(rate, 0.6), rate, { low: 900, high: 4600, gain: 1, attack: 0.09, seconds: 0.12, seed: 15 }), rate, 0.005);

/** Two pieces of metal: many tones that do not match, only their highs remain. */
const metal = (seconds: number, length: number): Tone => (rate) => {
    const parts = [3140, 4230, 5410, 6170, 7280, 8430, 9310, 10_470].map((frequency, index): Mode => [frequency, 0.16 - index * 0.008, seconds * (1 - index * 0.05)]);
    return finish(rustle(ring(samples(rate, length), rate, parts), rate, { low: 5200, high: 12_000, gain: 1.5, seconds: seconds * 0.9, seed: 16 }), rate, 0.0006);
};
export const closedHat = metal(0.036, 0.26);
export const openHat = metal(0.13, 0.7);

/** Rain on a window pane, left and right: every drop on its own, big ones deep and rare, small ones bright and often. Far behind them the many that hit the street, too many to tell apart. */
export function rain(rate: number, seconds: number, seed = 21): [Float32Array, Float32Array] {
    const random = randomFrom(seed);
    const sides: [Float32Array, Float32Array] = [samples(rate, seconds), samples(rate, seconds)];
    const { length } = sides[0];
    const drop = (at: number, loud: number, side: number, modes: Mode[], splash: number) => {
        const [left, right] = [Math.sqrt(1 - side) * loud, Math.sqrt(side) * loud];
        const one = ring(samples(rate, Math.min(0.12, Math.max(...modes.map(([, , long]) => long)) * 6)), rate, modes);
        let last = 0;
        for (let index = 0; index < one.length; index++) {
            last += (random() * 2 - 1 - last) * 0.45;
            const value = (one[index]! + last * splash * Math.exp(-index / (rate * 0.0025))) * Math.min(1, index / (rate * 0.0009));
            // The end runs into the beginning, so that the loop has no seam.
            const place = (at + index) % length;
            sides[0][place]! += value * left;
            sides[1][place]! += value * right;
        }
    };
    // Showers: for a moment more, for a moment fewer.
    const busy = (at: number) => 0.55 + 0.3 * Math.sin((TAU * 2 * at) / length) + 0.15 * Math.sin((TAU * 5 * at) / length + 1);
    const place = () => {
        for (;;) {
            const at = Math.floor(random() * length);
            if (random() < busy(at)) return at;
        }
    };
    for (let count = 0; count < seconds * 550; count++) drop(place(), 0.043 * (0.3 + random()), random(), [[300 + random() ** 1.6 * 3400, 1, 0.0016 + random() * 0.004]], 0.55);
    for (let count = 0; count < seconds * 16; count++) {
        const size = random();
        const pitch = 2900 - 1900 * size + random() * 500;
        drop(place(), 0.04 + 0.13 * random() ** 2, 0.05 + 0.9 * random(), [[pitch, 0.7, 0.004 + 0.004 * size], [pitch * 1.83, 0.3, 0.003], [340 + 260 * random(), 0.55 * size, 0.012]], 0.9);
    }
    // The heavy ones from the gutter above, on the sill.
    for (let count = 0; count < seconds * 1.1; count++) drop(place(), 0.07 + 0.09 * random(), 0.2 + 0.6 * random(), [[210 + 140 * random(), 0.9, 0.02], [620 + 300 * random(), 0.5, 0.01], [1500 + 600 * random(), 0.25, 0.005]], 0.6);
    return sides;
}
