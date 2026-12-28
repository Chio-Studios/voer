/** Slow fades. Left alone, a single one keeps the whole window being drawn at the full rate of the screen. */
const SLOW = new Set(['pulse', 'orb-breathe']);

/** What of a fade is needed to lead it by hand. */
export interface Fade {
    animationName?: string;
    currentTime: CSSNumberish | null;
    pause: () => void;
}

/** Leads the fades by hand: the same course at the same speed, in fewer steps. */
export class Pulses {
    private readonly starts = new WeakMap<Fade, number>();

    /** Answers whether there was one. */
    step(fades: Fade[], now: number): boolean {
        let hasAny = false;
        for (const fade of fades) {
            if (!SLOW.has(fade.animationName ?? '')) continue;
            hasAny = true;
            let start = this.starts.get(fade);
            if (start === undefined) {
                start = now - Number(fade.currentTime ?? 0);
                this.starts.set(fade, start);
                fade.pause();
            }
            fade.currentTime = now - start;
        }
        return hasAny;
    }
}
