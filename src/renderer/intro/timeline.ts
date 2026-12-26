/** Moments of the intro in milliseconds. */
export const BEATS = {
    horizon: 60,
    eyes: 220,
    rings: 560,
    /** The chosen icon draws itself around the eyes, then it turns into the name. */
    sign: 420,
    blink: 930,
    change: 1090,
    letters: 1200,
    /** Here the beam waits until the app has its data. The opening runs on meanwhile. */
    wait: 1310,
    sweep: 1350,
    sweepEnd: 2800,
    charge: 2650,
    burst: 3020,
    unfold: 3060,
    landed: 4150,
    end: 5300,
} as const;
/** How long a find takes to become its card. */
export const UNFOLD = 1150;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
export const within = (at: number, from: number, to: number) => clamp((at - from) / (to - from));
export const mix = (a: number, b: number, share: number) => a + (b - a) * share;
export const easeOut = (share: number) => 1 - (1 - share) ** 3;
export const easeOutLong = (share: number) => 1 - (1 - share) ** 5;
export const easeBoth = (share: number) => (share < 0.5 ? 4 * share ** 3 : 1 - (-2 * share + 2) ** 3 / 2);
export const easeBothHard = (share: number) => (share < 0.5 ? 16 * share ** 5 : 1 - (-2 * share + 2) ** 5 / 2);
export const smooth = (share: number) => share * share * (3 - 2 * share);
