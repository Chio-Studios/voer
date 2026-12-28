import { isStill } from './still.ts';

const LAP = 950;
const COUNT = 650;
const GLIDE = 320;

/** Between two numbers, fast at first. The bar beside it takes the same course, see `.context .track i` in map-levels.css. */
export const countAt = (from: number, to: number, share: number) => Math.round(from + (to - from) * (1 - (1 - Math.min(1, share)) ** 3));

/** Lets numbers run from what they show right now to their new value. */
export class Counters {
    private readonly running = new Map<HTMLElement, { from: number; to: number; since: number }>();
    private readonly shown = new WeakMap<HTMLElement, number>();
    private frame = 0;

    run(part: HTMLElement, isAtOnce: boolean): void {
        const to = Number(part.dataset.count);
        const from = this.shown.get(part) ?? Number.parseInt(part.textContent ?? '', 10);
        if (isAtOnce || !Number.isFinite(from) || !part.checkVisibility()) {
            this.running.delete(part);
            return this.write(part, to);
        }
        this.running.set(part, { from, to, since: performance.now() });
        this.frame ||= requestAnimationFrame(this.step);
    }

    private readonly step = (now: number): void => {
        this.frame = 0;
        for (const [part, { from, to, since }] of this.running) {
            const share = isStill() ? 1 : Math.max(0, now - since) / COUNT;
            this.write(part, countAt(from, to, share));
            if (share >= 1 || !part.isConnected) this.running.delete(part);
        }
        if (this.running.size > 0) this.frame = requestAnimationFrame(this.step);
    };

    private write(part: HTMLElement, value: number): void {
        if (this.shown.get(part) === value) return;
        this.shown.set(part, value);
        part.textContent = `${value} %`;
    }
}

/** A light runs once around the edge. Its elements only exist that long. */
export class EdgeLight {
    private ring: HTMLElement | undefined;
    private turn: Animation | undefined;
    private start = 0;

    run(card: HTMLElement): void {
        const angle = this.angle;
        const isOn = this.ring !== undefined;
        if (!this.ring) {
            this.ring = document.createElement('i');
            this.ring.className = 'edge-light';
            this.ring.append(document.createElement('i'));
        }
        // The content of the card may have been put in order since.
        if (this.ring.parentElement !== card) card.append(this.ring);
        const { ring } = this;
        const beam = ring.firstElementChild;
        if (!beam) return;
        const opacity = isOn ? Number(getComputedStyle(ring).opacity) : 0;
        for (const old of [...ring.getAnimations(), ...beam.getAnimations()]) old.cancel();
        this.start = angle;
        ring.animate({ opacity: [opacity, 1, 1, 0], offset: [0, 0.12, 0.72, 1] }, { duration: LAP, fill: 'forwards' });
        const turn = beam.animate({ transform: [`rotate(${angle}deg)`, `rotate(${angle + 360}deg)`] }, { duration: LAP, easing: 'cubic-bezier(0.45, 0.1, 0.4, 1)', fill: 'forwards' });
        this.turn = turn;
        turn.onfinish = () => {
            ring.remove();
            this.ring = undefined;
            this.turn = undefined;
        };
    }

    private get angle(): number {
        return this.turn ? this.start + 360 * (this.turn.effect?.getComputedTiming().progress ?? 0) : -60;
    }
}

interface Spot {
    left: number;
    width: number;
}

/** Where the parts of the bar are right now, also in the middle of a movement. */
function spotsOf(card: HTMLElement): Map<Element, Spot> {
    const bar = card.querySelector<HTMLElement>('.share-bar');
    if (!bar?.offsetWidth) return new Map();
    const box = bar.getBoundingClientRect();
    const scale = box.width / bar.offsetWidth;
    return new Map([...bar.children].map((part) => {
        const { left, width } = part.getBoundingClientRect();
        return [part, { left: (left - box.left) / scale, width: width / scale }];
    }));
}

/** Lets the parts of the bar glide to their new size. Call it before the change, and the answer after it. */
export function glideBar(card: HTMLElement): () => void {
    const before = spotsOf(card);
    return () => {
        if (before.size === 0) return;
        for (const part of before.keys()) for (const old of part.getAnimations()) old.cancel();
        for (const [part, { left, width }] of spotsOf(card)) {
            const old = before.get(part);
            if (!old || width === 0 || Math.abs(old.left - left) + Math.abs(old.width - width) < 0.5) continue;
            part.animate({ transform: [`translateX(${old.left - left}px) scaleX(${old.width / width})`, 'none'] }, { duration: GLIDE, easing: 'ease-out' });
        }
    };
}
