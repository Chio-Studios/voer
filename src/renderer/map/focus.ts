import { useSyncExternalStore } from 'react';
import type { MapNode } from './graph.ts';

interface Hud {
    node: MapNode | undefined;
    zoom: number;
}

let hud: Hud = { node: undefined, zoom: 1 };
const listeners = new Set<() => void>();

export function setHud(patch: Partial<Hud>): void {
    if (Object.entries(patch).every(([key, value]) => hud[key as keyof Hud] === value)) return;
    hud = { ...hud, ...patch };
    for (const listener of listeners) listener();
}

export const zoomNow = () => hud.zoom;

/** What is in view right now and how close, for the displays at the edge. */
export function useHud(): Hud {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }, () => hud);
}
