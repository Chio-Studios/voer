import { useLayoutEffect, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { Drawer, Side } from '../lib/drawers.ts';

const LEAST: Record<Drawer, number> = { master: 340, github: 380 };
/** How much of the window beside it always stays visible. */
const REST = 240;
const STEP = 40;

/** Width of a drawer, dragged at its inner edge. A double click restores the normal one. */
export function useDrawerWidth(drawer: Drawer, side: Side, element: RefObject<HTMLElement | null>) {
    const saved = `${drawer}-width`;
    const outward = side === 'right' ? -1 : 1;
    const [width, setWidth] = useState(() => Number(localStorage.getItem(saved)) || undefined);
    // The other drawer and the preview of the master make room according to this, see `drawer.css`.
    useLayoutEffect(() => {
        const own = element.current;
        const stage = own?.parentElement;
        if (!own || !stage) return;
        const tell = () => stage.style.setProperty(`--${saved}`, `${own.offsetWidth}px`);
        const observer = new ResizeObserver(tell);
        tell();
        observer.observe(own);
        return () => {
            observer.disconnect();
            stage.style.removeProperty(`--${saved}`);
        };
    }, [element, saved]);
    const save = (next: number | undefined) => {
        if (next === undefined) localStorage.removeItem(saved);
        else localStorage.setItem(saved, String(Math.round(next)));
        setWidth(next);
    };
    const now = () => element.current?.offsetWidth ?? LEAST[drawer];
    const within = (wanted: number) => Math.max(LEAST[drawer], Math.min(wanted, (element.current?.parentElement?.clientWidth ?? innerWidth) - REST));
    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        const handle = event.currentTarget;
        const start = event.clientX;
        const from = now();
        let hasMoved = false;
        handle.setPointerCapture(event.pointerId);
        document.body.classList.add('resizing');
        const move = (current: globalThis.PointerEvent) => {
            hasMoved = true;
            setWidth(within(from + (current.clientX - start) * outward));
        };
        const end = () => {
            handle.removeEventListener('pointermove', move);
            document.body.classList.remove('resizing');
            // Dragged further than there is room for, the width that was visible counts.
            if (hasMoved) save(now());
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('lostpointercapture', end, { once: true });
    };
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        const by = event.key === 'ArrowLeft' ? -STEP : event.key === 'ArrowRight' ? STEP : 0;
        if (!by) return;
        event.preventDefault();
        save(within(now() + by * outward));
    };
    return { width, handle: { onPointerDown, onKeyDown, onDoubleClick: () => save(undefined) } };
}
