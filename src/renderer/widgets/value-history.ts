const KEY = 'value-history';
const MOST = 60;
const GAP = 5 * 60_000;

export interface Point {
    at: number;
    value: number;
}

function load(): Record<string, Point[]> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return typeof saved === 'object' && saved !== null ? (saved as Record<string, Point[]>) : {};
    } catch {
        return {};
    }
}

/** Appends a value, per five minutes only the newest stays. */
export function addPoint(points: Point[], next: Point): Point[] {
    const last = points.at(-1);
    const isSame = last !== undefined && Math.floor(last.at / GAP) === Math.floor(next.at / GAP);
    return [...(isSame ? points.slice(0, -1) : points), next].slice(-MOST);
}

export function rememberValue(key: string, value: number): Point[] {
    const all = load();
    const points = addPoint(Array.isArray(all[key]) ? all[key] : [], { at: Date.now(), value });
    localStorage.setItem(KEY, JSON.stringify({ ...all, [key]: points }));
    return points;
}

/** Line in a field of 100 by 100, lowest value at the bottom. */
export function sparkline(points: Point[]): string {
    const values = points.map(({ value }) => value);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return points.map(({ value }, index) => `${((index / Math.max(1, points.length - 1)) * 100).toFixed(1)},${(high === low ? 50 : 96 - ((value - low) / (high - low)) * 92).toFixed(1)}`).join(' ');
}
