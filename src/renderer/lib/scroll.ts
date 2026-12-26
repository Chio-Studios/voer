/** The nearest box around a spot that can be scrolled in this direction. */
export function scrollerOf(target: EventTarget | null, axis: 'x' | 'y', within: Element = document.body): HTMLElement | undefined {
    for (let element = target instanceof Element ? target : null; element && element !== within; element = element.parentElement) {
        if (!(element instanceof HTMLElement)) continue;
        const room = axis === 'y' ? element.scrollHeight - element.clientHeight : element.scrollWidth - element.clientWidth;
        if (room <= 1) continue;
        const style = getComputedStyle(element);
        if (/auto|scroll/.test(axis === 'y' ? style.overflowY : style.overflowX)) return element;
    }
    return undefined;
}

const CONTROL = 'button, input, select, textarea, summary, a[href]';
export const isControl = (target: EventTarget | null): boolean => target instanceof Element && target.closest(CONTROL) !== null;

/** A widget is grabbed by its title, its buttons next to it click as always. */
export const isWidgetHandle = (target: EventTarget | null): boolean => target instanceof Element && target.closest('.widget > header') !== null && !isControl(target);

const REST = 200;
const MOST = 25;

/** Remembers whether a movement of the mouse wheel zooms or scrolls until the wheel rests briefly. */
export class WheelGesture {
    private mode: 'zoom' | 'scroll' = 'zoom';
    private at = -Infinity;

    /** Ctrl and ⌘ always zoom. Without a key the wheel scrolls if the movement began above a list. */
    next(now: number, { hasKey, isOverList }: { hasKey: boolean; isOverList: boolean }): 'zoom' | 'scroll' {
        if (hasKey) this.mode = 'zoom';
        else if (now - this.at > REST) this.mode = isOverList ? 'scroll' : 'zoom';
        this.at = now;
        return this.mode;
    }
}

/** Two fingers deliver small values, a mouse wheel with Ctrl very large ones. Hand control calculates precisely itself. */
export function zoomDelta({ deltaY, ctrlKey, isTrusted }: Pick<WheelEvent, 'deltaY' | 'ctrlKey' | 'isTrusted'>): number {
    return ctrlKey && isTrusted ? Math.max(-MOST, Math.min(MOST, deltaY)) : deltaY;
}
