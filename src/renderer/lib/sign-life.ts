import { isStill } from '../map/still.ts';

const WAVE = 750;
/** Steps that follow each other faster than this become one wave. */
const GAP = 1800;
/** So small a movement looks the same with fewer pictures, and each one costs. */
const EVERY = 1000 / 30;

/** A wave leaves the sign once. Its element only exists that long. */
export function sendWave(sign: Element): void {
    if (isStill() || !sign.checkVisibility()) return;
    const wave = document.createElement('i');
    wave.className = 'sign-wave';
    wave.dataset.passing = '';
    sign.append(wave);
    const run = wave.animate({ transform: ['scale(0.7)', 'scale(2.5)'], opacity: [0.75, 0] }, { duration: WAVE, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)' });
    run.pause();
    waves.set(wave, { run, since: performance.now() });
    timer ??= setInterval(lead, EVERY);
}

const waves = new Map<HTMLElement, { run: Animation; since: number }>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Leads all waves together, and only as long as there are any. */
function lead(): void {
    const now = performance.now();
    for (const [wave, { run, since }] of waves) {
        if (now - since < WAVE && wave.isConnected && !isStill()) run.currentTime = now - since;
        else {
            wave.remove();
            waves.delete(wave);
        }
    }
    if (waves.size > 0) return;
    clearInterval(timer);
    timer = undefined;
}

/** Counts the steps of a session. Many at once are summed up, and the last one is never lost. */
export class Steps {
    private seen: number | undefined;
    private sentAt = -Infinity;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private readonly send: () => void;

    constructor(send: () => void) {
        this.send = send;
    }

    see(steps: number, now = performance.now()): void {
        const before = this.seen;
        this.seen = steps;
        if (before === undefined || steps <= before || this.timer) return;
        const wait = this.sentAt + GAP - now;
        if (wait <= 0) return this.go(now);
        this.timer = setTimeout(() => this.go(now + wait), wait);
    }

    /** The work is over: what was still to come is dropped, and next time it starts counting from there. */
    stop(): void {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.seen = undefined;
    }

    private go(now: number): void {
        this.timer = undefined;
        this.sentAt = now;
        this.send();
    }
}
