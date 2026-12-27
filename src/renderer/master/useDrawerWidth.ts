import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { MasterSide } from '../map/options.ts';

const SAVED = 'master-width';
const LEAST = 340;
/** How much of the window beside it always stays visible. */
const REST = 240;
const STEP = 40;

const readWidth = () => Number(localStorage.getItem(SAVED)) || undefined;

/** Width of the master, dragged at its inner edge. A double click restores the normal one. */
export function useDrawerWidth(side: MasterSide) {
    const outward = side === 'right' ? -1 : 1;
    const [width, setWidth] = useState(readWidth);
    const save = (next: number | undefined) => {
        if (next === undefined) localStorage.removeItem(SAVED);
        else localStorage.setItem(SAVED, String(Math.round(next)));
        setWidth(next);
    };
    const within = (handle: HTMLElement, wanted: number) => Math.max(LEAST, Math.min(wanted, (handle.parentElement?.parentElement?.clientWidth ?? innerWidth) - REST));
    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        const handle = event.currentTarget;
        const start = event.clientX;
        const from = handle.parentElement?.offsetWidth ?? LEAST;
        let next: number | undefined;
        handle.setPointerCapture(event.pointerId);
        document.body.classList.add('resizing');
        const move = (current: globalThis.PointerEvent) => {
            next = within(handle, from + (current.clientX - start) * outward);
            setWidth(next);
        };
        const end = () => {
            handle.removeEventListener('pointermove', move);
            document.body.classList.remove('resizing');
            if (next !== undefined) save(next);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('lostpointercapture', end, { once: true });
    };
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        const by = event.key === 'ArrowLeft' ? -STEP : event.key === 'ArrowRight' ? STEP : 0;
        if (!by) return;
        event.preventDefault();
        save(within(event.currentTarget, (event.currentTarget.parentElement?.offsetWidth ?? LEAST) + by * outward));
    };
    return { width, handle: { onPointerDown, onKeyDown, onDoubleClick: () => save(undefined) } };
}
