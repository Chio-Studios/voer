import type { SystemLoad } from '../../shared/system.ts';

export interface LoadPoint {
    at: number;
    cpu: number;
    memory: number;
}

export const SPAN = 5 * 60_000;
let points: LoadPoint[] = [];
let last: SystemLoad | undefined;

/** Remembers the last minutes as long as the app is running. */
export function rememberLoad(system: SystemLoad, now = Date.now()): LoadPoint[] {
    if (system === last) return points;
    last = system;
    points = [...points.filter(({ at }) => now - at <= SPAN), { at: now, cpu: system.cpu, memory: (system.memoryUsed / system.memoryTotal) * 100 }];
    return points;
}

/** Line for an SVG of width 100 and height 100, now is on the right. */
export function linePoints(history: LoadPoint[], value: 'cpu' | 'memory', now: number): string {
    return history.map((point) => `${(100 - ((now - point.at) / SPAN) * 100).toFixed(1)},${(100 - Math.min(100, point[value])).toFixed(1)}`).join(' ');
}
