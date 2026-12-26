import { isControl, scrollerOf } from '../lib/scroll.ts';
import type { Point } from './geometry.ts';

const SLOP = 14;
const FOCUSABLE = 'input, textarea, select, button, a[href], [tabindex]';
/** The mouse's id; elements may capture it, a made-up one they may not. */
const POINTER = 1;
/** Sensitivity of the map when spreading two fingers, see `MapEngine`. */
const PER_STEP = 0.012;

/** Uses the interface like a mouse, so that every spot works by hand without a rebuild. */
export class HandMouse {
    /** `lists` is set if the grip began in a list: then dragging scrolls instead of moving something. */
    private pressed: { target: Element; from: Point; isMoved: boolean; lists?: { x: HTMLElement | undefined; y: HTMLElement | undefined } } | undefined;
    private last: Point = { x: 0, y: 0 };

    move(point: Point): void {
        const target = this.under(point);
        if (this.pressed && Math.hypot(point.x - this.pressed.from.x, point.y - this.pressed.from.y) > SLOP) this.pressed.isMoved = true;
        const lists = this.pressed?.lists;
        if (lists) {
            if (this.pressed?.isMoved) {
                lists.y?.scrollBy(0, this.last.y - point.y);
                lists.x?.scrollBy(this.last.x - point.x, 0);
            }
            this.last = point;
            return;
        }
        this.fire('pointermove', target, point, this.pressed ? 1 : 0);
        this.last = point;
    }

    down(point: Point): void {
        const target = this.under(point);
        const lists = { x: scrollerOf(target, 'x'), y: scrollerOf(target, 'y') };
        const isList = lists.x !== undefined || lists.y !== undefined;
        this.pressed = { target, from: point, isMoved: false, ...(isList ? { lists } : {}) };
        if (!isList) this.fire('pointerdown', target, point, 1);
        const focusable = target.closest<HTMLElement>(FOCUSABLE);
        focusable?.focus();
        this.last = point;
    }

    up(): void {
        const { pressed, last } = this;
        if (!pressed) return;
        this.pressed = undefined;
        // When letting go the hand slips slightly, what was meant is the spot where it grabbed.
        const point = pressed.isMoved ? last : pressed.from;
        const target = pressed.isMoved ? this.under(point) : pressed.target;
        if (!pressed.lists) this.fire('pointerup', target, point, 0);
        // The map opens cards itself, only buttons inside a widget need a click there.
        if (!pressed.isMoved && target instanceof HTMLElement && (!target.closest('.map') || isControl(target))) target.click();
    }

    /** The hand has left the picture. */
    leave(): void {
        this.up();
        document.querySelector('.map')?.dispatchEvent(new PointerEvent('pointerleave'));
    }

    /** Zooms around a spot, `factor` above 1 goes in. */
    zoom(point: Point, factor: number): void {
        this.under(point).dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, clientX: point.x, clientY: point.y, deltaY: -Math.log(factor) / PER_STEP }));
    }

    private under({ x, y }: Point): Element {
        return document.elementFromPoint(x, y) ?? document.body;
    }

    private fire(type: string, target: Element, point: Point, buttons: number): void {
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: POINTER, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons, clientX: point.x, clientY: point.y, movementX: point.x - this.last.x, movementY: point.y - this.last.y }));
    }
}
