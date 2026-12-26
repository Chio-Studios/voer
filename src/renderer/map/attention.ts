import type { Rect } from './layouts.ts';

/** A card on the screen with everything that moves on it. */
export interface Body {
    id: string;
    /** Where the card would be without the lens. */
    base: Rect;
    /** Size it blooms to under the lens. */
    bloom: { w: number; h: number };
    /** 0 to 1, how much it is in view. */
    attention: number;
    w: number;
    h: number;
    /** Shift caused by neighbors and the window edge. */
    dx: number;
    dy: number;
}

export interface Lens {
    x: number;
    y: number;
    radius: number;
    /** 0 to 1, fades in and out. */
    strength: number;
}

const FOCUS = 10.5;
const GAP = 10;
const REACH = 1.32;
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

export function smoothstep(value: number): number {
    const x = clamp(value, 0, 1);
    return x * x * (3 - 2 * x);
}

/** Share by which a value approaches its target in this time, independent of the frame rate. */
export const approach = (speed: number, seconds: number) => 1 - Math.exp(-speed * seconds);

/** Distance from the edge of the card, 0 inside. */
export function distanceTo(rect: Rect, x: number, y: number): number {
    return Math.hypot(Math.max(rect.x - x, 0, x - rect.x - rect.w), Math.max(rect.y - y, 0, y - rect.y - rect.h));
}

export const screenRect = (body: Body): Rect => ({ x: body.base.x + body.base.w / 2 + body.dx - body.w / 2, y: body.base.y + body.base.h / 2 + body.dy - body.h / 2, w: body.w, h: body.h });

/** How much attention each card gets: the one hit all of it, those around it by proximity. */
export function attentionGoals(bodies: Body[], lens: Lens, focused: string | undefined): number[] {
    const near = bodies.map((body) => (body.id === focused ? 1 : smoothstep(1 - distanceTo(body.base, lens.x, lens.y) / (lens.radius * 0.8)) * 0.62) * lens.strength);
    const sum = near.reduce((total, value) => total + Math.exp(value * FOCUS), 0);
    const most = Math.max(0, ...near);
    return near.map((value, index) => (bodies[index]?.id === focused ? lens.strength : Math.min(0.55, value * 0.4 + (Math.exp(value * FOCUS) / sum) * most * 0.5)));
}

/** Pushes aside everything the bloomed card would cover, and keeps it in view. */
export function part(bodies: Body[], focused: Body | undefined, view: { width: number; height: number }, lerp: number): boolean {
    let isMoving = false;
    const strength = focused ? smoothstep((focused.attention - 0.15) / 0.55) * (focused.w > focused.base.w + 4 || focused.h > focused.base.h + 4 ? 1 : 0) : 0;
    const center = focused && { x: focused.base.x + focused.base.w / 2, y: focused.base.y + focused.base.h / 2 };
    const held = focused && center && { x: clamp(center.x, Math.min(focused.w / 2 + GAP, view.width / 2), Math.max(view.width - focused.w / 2 - GAP, view.width / 2)), y: clamp(center.y, Math.min(focused.h / 2 + GAP, view.height / 2), Math.max(view.height - focused.h / 2 - GAP, view.height / 2)) };
    for (const [index, body] of bodies.entries()) {
        let goalX = 0;
        let goalY = 0;
        if (focused && center && held && strength > 0.005) {
            if (body === focused) {
                goalX = (held.x - center.x) * strength;
                goalY = (held.y - center.y) * strength;
            } else {
                const own = { x: body.base.x + body.base.w / 2, y: body.base.y + body.base.h / 2 };
                let [x, y] = [own.x - held.x, own.y - held.y];
                if (Math.hypot(x, y) < 1) [x, y] = [Math.cos(index * 2.4), Math.sin(index * 2.4)];
                const need = Math.max(Math.abs(x) / ((focused.w + body.w) / 2 + GAP), Math.abs(y) / ((focused.h + body.h) / 2 + GAP));
                if (need < REACH) {
                    const ray = Math.max(1, Math.hypot(x, y));
                    const push = need < 1 ? Math.min(320, ray / Math.max(0.05, need) - ray + 4) : 6 * smoothstep(1 - (need - 1) / (REACH - 1));
                    goalX = (x / ray) * push * strength;
                    goalY = (y / ray) * push * strength;
                }
            }
        }
        const [moveX, moveY] = [(goalX - body.dx) * lerp, (goalY - body.dy) * lerp];
        body.dx += moveX;
        body.dy += moveY;
        if (Math.abs(moveX) + Math.abs(moveY) > 0.04) isMoving = true;
        else [body.dx, body.dy] = [goalX, goalY];
    }
    return isMoving;
}
