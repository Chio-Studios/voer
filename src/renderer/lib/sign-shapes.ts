import type { SessionState } from '../../shared/types.ts';

type Point = readonly [x: number, y: number];

const TAU = Math.PI * 2;
const between = (a: Point, b: Point, share: number): Point => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Points along a line, evenly by length. */
function along(line: Point[], amount: number): Point[] {
    const lengths = line.slice(1).map((point, index) => distance(line[index] ?? point, point));
    const whole = lengths.reduce((sum, length) => sum + length, 0);
    return Array.from({ length: amount }, (_, step) => {
        let left = whole * (step / amount);
        const at = lengths.findIndex((length) => (left <= length ? true : ((left -= length), false)));
        const [from, to] = [line[at], line[at + 1]];
        return from && to ? between(from, to, (lengths[at] ?? 0) > 0 ? left / (lengths[at] ?? 1) : 0) : (line[0] ?? [6, 6]);
    });
}

const circle = (radius: number, amount: number): Point[] => Array.from({ length: amount }, (_, step) => [6 + Math.sin((step / amount) * TAU) * radius, 6 - Math.cos((step / amount) * TAU) * radius]);
/** Clockwise from the top. The corners are always among the points, otherwise they would be cut off. */
function polygon(corners: Point[], amount: number): Point[] {
    const points = along([...corners, corners[0] ?? [6, 6]], amount);
    for (const corner of corners) {
        const nearest = points.reduce((best, point, index) => (distance(point, corner) < distance(points[best] ?? point, corner) ? index : best), 0);
        points[nearest] = corner;
    }
    return points;
}
/** There and back again, so that an open line has as many points as an outline. */
const line = (points: Point[], amount: number) => polygon([...points, ...points.slice(1, -1).toReversed()], amount);
/** What a state does not need lies on its outline, where nobody sees it. */
const spot = (at: Point, amount: number): Point[] => Array.from({ length: amount }, () => at);

const [OUTER, INNER, EXTRA] = [24, 12, 6];
const DIAMOND: Point[] = [[6, 1.2], [10.8, 6], [6, 10.8], [1.2, 6]];
const TRIANGLE: Point[] = [[6, 1.6], [10.5, 9.8], [1.5, 9.8]];
const SHAPES: Record<SessionState, [Point[], Point[], Point[]]> = {
    busy: [circle(4.5, OUTER), circle(1.4, INNER), spot([6, 1.5], EXTRA)],
    ready: [polygon(TRIANGLE, OUTER), spot([6, 1.6], INNER), spot([6, 1.6], EXTRA)],
    asks: [polygon(DIAMOND, OUTER), line([[6, 3.6], [6, 8.4]], INNER), spot([6, 1.2], EXTRA)],
    done: [polygon(DIAMOND, OUTER), line([[4.2, 6], [5.6, 7.4], [8, 4.8]], INNER), spot([6, 1.2], EXTRA)],
    paused: [line([[4, 2.5], [4, 9.5]], OUTER), line([[8, 2.5], [8, 9.5]], INNER), spot([4, 2.5], EXTRA)],
    ended: [line([[4.2, 1.8], [1.8, 1.8], [1.8, 10.2], [4.2, 10.2]], OUTER), line([[7.8, 1.8], [10.2, 1.8], [10.2, 10.2], [7.8, 10.2]], INNER), line([[4.2, 6], [7.8, 6]], EXTRA)],
};

const round = (value: number) => String(Math.round(value * 100) / 100);
const outline = (points: Point[]) => `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;

/** The sign of every state, all drawn with the same number of points: so one can turn into the other, see `.sign path` in sign.css. */
export const SIGNS = Object.fromEntries(Object.entries(SHAPES).map(([state, parts]) => [state, parts.map(outline).join('')])) as Record<SessionState, string>;

export const isState = (name: string): name is SessionState => Object.hasOwn(SIGNS, name);
