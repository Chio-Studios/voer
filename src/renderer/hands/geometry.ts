/* Calculations based on the hand control of “Continuous UI” by Chuanqi Sun (MIT), see LICENSES.md */

export interface Point {
    x: number;
    y: number;
}

export interface Landmark extends Point {
    z: number;
}

export type Side = 'left' | 'right';

/** Numbers of the points the model delivers per hand. */
const THUMB = [1, 2, 3, 4] as const;
const INDEX = [5, 6, 7, 8] as const;
const PALM = [0, 5, 9, 13, 17] as const;
const MIN_SPAN = 0.22;
const MAX_SPAN = 1.32;
const PINCH_DOWN = 0.5;
const PINCH_UP = 0.67;
const DEBOUNCE = 2;
const DEADBAND = 0.012;
const SURER = 0.12;

const ZERO: Landmark = { x: 0, y: 0, z: 0 };
const at = (points: Landmark[], index: number) => points[index] ?? ZERO;
const distance = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** From share of the picture to pixels, otherwise horizontal and vertical distances would have different lengths. */
export const inPixels = (points: Landmark[], width: number, height: number): Landmark[] => points.map(({ x, y, z }) => ({ x: x * width, y: y * height, z: z * width }));

function boneLength(points: Landmark[], bones: readonly number[]): number {
    return bones.slice(1).reduce((sum, bone, index) => sum + distance(at(points, bones[index] ?? 0), at(points, bone)), 0);
}

/** 0 with thumb and index finger closed, 1 with them wide open, regardless of the distance to the camera. */
export function openness(points: Landmark[]): number {
    const span = distance(at(points, 4), at(points, 8)) / (0.5 * (boneLength(points, INDEX) + boneLength(points, THUMB)) || 1e-6);
    return clamp01((span - MIN_SPAN) / (MAX_SPAN - MIN_SPAN));
}

export function pinchRatio(points: Landmark[]): number {
    return distance(at(points, 4), at(points, 8)) / (Math.max(distance(at(points, 2), at(points, 6)), distance(at(points, 3), at(points, 7))) || 1e-6);
}

export function palmOf(points: Landmark[]): Point {
    const sum = PALM.reduce((total, index) => ({ x: total.x + at(points, index).x, y: total.y + at(points, index).y }), { x: 0, y: 0 });
    return { x: sum.x / PALM.length, y: sum.y / PALM.length };
}

/** The part of the camera picture that reaches the whole window; at its edge the hand is still fully visible. */
const REACH = { left: 0.18, right: 0.82, top: 0.2, bottom: 0.72 };
const HAND_SIZE = 0.75;

/** Spot in the window, mirrored. Width and height count separately, otherwise a wide monitor would be hard to hit vertically. */
export function toWindow({ x, y }: Point, area: { width: number; height: number }): Point {
    return { x: ((1 - x - REACH.left) / (REACH.right - REACH.left)) * area.width, y: ((y - REACH.top) / (REACH.bottom - REACH.top)) * area.height };
}

/** The whole hand around its pointer, undistorted. `aspect` is width by height of the camera picture. */
export function handAround(cursor: Point, points: Point[], middle: Point, aspect: number, height: number): Point[] {
    const size = height * HAND_SIZE;
    return points.map(({ x, y }) => ({ x: cursor.x - (x - middle.x) * aspect * size, y: cursor.y + (y - middle.y) * size }));
}

/** 1€ filter: calm when the hand rests, and without lag when it moves quickly. */
export class Smoother {
    private value: number | undefined;
    private speed = 0;
    private time = 0;
    private readonly cutoff: number;
    private readonly beta: number;

    constructor(cutoff: number, beta: number) {
        this.cutoff = cutoff;
        this.beta = beta;
    }

    next(now: number, input: number): number {
        if (this.value === undefined) {
            [this.value, this.time] = [input, now];
            return input;
        }
        const seconds = Math.max(1e-3, (now - this.time) / 1000);
        const share = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * seconds));
        this.time = now;
        this.speed += share(1) * ((input - this.value) / seconds - this.speed);
        this.value += share(this.cutoff + this.beta * Math.abs(this.speed)) * (input - this.value);
        return this.value;
    }
}

/** Grabbing and letting go with a gap in between, so that a tremble does not count as a click. */
export class Pinch {
    isClosed = false;
    private pending = 0;

    next(ratio: number): 'down' | 'up' | undefined {
        const isTurning = this.isClosed ? ratio > PINCH_UP : ratio < PINCH_DOWN;
        this.pending = isTurning ? this.pending + 1 : 0;
        if (this.pending < DEBOUNCE) return undefined;
        this.pending = 0;
        this.isClosed = !this.isClosed;
        return this.isClosed ? 'down' : 'up';
    }
}

/** Middle, ring and little finger: base joint and tip. */
const OTHER_FINGERS = [
    [9, 12],
    [13, 16],
    [17, 20],
] as const;
const CURLED = 1.35;
const STRETCHED = 1.55;
const ARM_AFTER = 180;

/** How far the three other fingers are stretched: about 1 in a fist, almost 2 with an open hand. The middle one of the three counts. */
export function reach(points: Landmark[]): number {
    const wrist = at(points, 0);
    const [, middle = 2] = OTHER_FINGERS.map(([base, tip]) => distance(at(points, tip), wrist) / (distance(at(points, base), wrist) || 1e-6)).sort((a, b) => a - b);
    return middle;
}

/** The clutch of the zoom: it only grips once the other fingers are curled for a moment, and lets go at once when they open. */
export class Clutch {
    isEngaged = false;
    private since: number | undefined;

    next(now: number, reached: number): boolean {
        if (this.isEngaged) this.isEngaged = reached < STRETCHED;
        else if (reached > CURLED) this.since = undefined;
        else {
            this.since ??= now;
            this.isEngaged = now - this.since >= ARM_AFTER;
        }
        if (this.isEngaged) this.since = undefined;
        return this.isEngaged;
    }
}

/** Only passes on changes larger than the trembling of the fingers. */
export class Caliper {
    private held: number | undefined;

    /** How much the opening has changed. */
    next(open: number): number {
        if (this.held === undefined) {
            this.held = open;
            return 0;
        }
        const change = open - this.held;
        if (Math.abs(change) <= DEADBAND) return 0;
        const next = open - Math.sign(change) * DEADBAND;
        const moved = next - this.held;
        this.held = next;
        return moved;
    }
}

export interface SeenHand {
    points: Landmark[];
    /** What the model calls them; it expects a mirror image, so they are swapped. */
    label: string;
    score: number;
}

const sideOf = ({ label }: SeenHand): Side | undefined => (label === 'Left' ? 'right' : label === 'Right' ? 'left' : undefined);

/** Which hand is which. If two disagree, the more certain one wins, otherwise the position in the picture. */
export function assignHands(hands: SeenHand[]): Partial<Record<Side, SeenHand>> {
    const [a, b] = hands;
    if (!a) return {};
    // In the unmirrored camera picture the right hand is on the left.
    const byPlace = (hand: SeenHand): Side => (palmOf(hand.points).x < 0.5 ? 'right' : 'left');
    if (!b) return { [sideOf(a) ?? byPlace(a)]: a };
    const [sideA, sideB] = [sideOf(a), sideOf(b)];
    const isTrusted = sideA && (sideA !== sideB || a.score - b.score > SURER);
    const isOtherTrusted = sideB && b.score - a.score > SURER;
    const first: Side = isTrusted ? sideA : isOtherTrusted ? (sideB === 'left' ? 'right' : 'left') : palmOf(a.points).x < palmOf(b.points).x ? 'right' : 'left';
    return first === 'left' ? { left: a, right: b } : { left: b, right: a };
}
