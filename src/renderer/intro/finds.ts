import type { Rect } from '../map/layouts.ts';
import type { NodeKind } from '../map/graph.ts';
import { BEATS, easeBoth, mix, smooth, UNFOLD, within } from './timeline.ts';

/** A card of the map as the intro needs it. */
export interface IntroCard {
    id: string;
    kind: NodeKind;
    title: string;
    /** Where it lies in the end, in window pixels. */
    rect: Rect;
    isInView: boolean;
    isWaiting: boolean;
    /** Ended sessions and widgets are found too, but quietly. */
    isQuiet: boolean;
}

export interface Tag {
    side: 1 | -1;
    up: 1 | -1;
    reach: number;
    text: string;
}

/** A card as a point on the instrument, before it unfolds. */
export interface Find {
    id: string;
    kind: NodeKind;
    isWaiting: boolean;
    isQuiet: boolean;
    ring: number;
    angle: number;
    x: number;
    y: number;
    /** When the beam finds it, and when it sets off for its place. */
    litAt: number;
    goAt: number;
    tag?: Tag;
}

export interface Staged extends Rect {
    opacity: number;
}

/** Everything is laid out for this size and grows with the window. */
export const SIZE = { width: 1512, height: 945 };
export const RINGS = [272, 338, 404];
const RING_OF: Record<NodeKind, number> = { session: 0, project: 1, folder: 1, task: 2, note: 2, tool: 2 };
const STARTS = [-1.18, -1.42, -0.95];
const TURN = Math.PI * 2;
const MOST_TAGS = 16;
const LONGEST = 24;
const LETTER = 6.05;
/** All set off within this time, no matter how many there are. */
const SPREAD = 270;
const POINT = 7;

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Every name looks for a free spot next to its point; without one it stays away. */
function addTags(finds: Find[], titles: Map<string, string>, unit: number): void {
    const points = finds.map((find) => ({ id: find.id, x: find.x - 11 * unit, y: find.y - 11 * unit, w: 22 * unit, h: 22 * unit }));
    const taken: Rect[] = [];
    const wanted = finds.filter((find) => !find.isQuiet && find.ring < 2).sort((a, b) => Number(b.isWaiting) - Number(a.isWaiting) || a.ring - b.ring);
    for (const find of wanted) {
        if (taken.length >= MOST_TAGS) return;
        const title = titles.get(find.id) ?? '';
        const text = title.length > LONGEST ? `${title.slice(0, LONGEST - 1)}…` : title;
        const side = Math.cos(find.angle) < 0 ? -1 : 1;
        const up = Math.sin(find.angle) < 0 ? -1 : 1;
        const width = text.length * LETTER * unit;
        const boxOf = (tag: Tag): Rect => {
            const x = find.x + (tag.reach + 29) * tag.side * unit;
            return { x: (tag.side < 0 ? x - width : x) - 6 * unit, y: find.y + (tag.reach + 6) * tag.up * unit - 9 * unit, w: width + 12 * unit, h: 18 * unit };
        };
        const places: Tag[] = ([[side, up, 14], [side, -up, 14], [side, up, 30], [-side, up, 14], [side, -up, 30], [-side, -up, 14], [side, up, 48]] as [1 | -1, 1 | -1, number][]).map(([own, own2, reach]) => ({ side: own, up: own2, reach, text }));
        const free = places.find((tag) => ![...taken, ...points.filter((point) => point.id !== find.id)].some((other) => overlaps(boxOf(tag), other)));
        if (!free) continue;
        find.tag = free;
        taken.push(boxOf(free));
    }
}

/** Distributes the cards on the rings, in the order in which the beam passes them. */
export function findsOf(cards: IntroCard[], center: { x: number; y: number }, unit: number): Find[] {
    const finds = RINGS.flatMap((radius, ring) => {
        const own = cards.filter((card) => RING_OF[card.kind] === ring);
        return own.map(({ id, kind, isWaiting, isQuiet }, index): Find => {
            const angle = (STARTS[ring] ?? 0) + (index / own.length) * TURN + (own.length < 20 ? (index % 2) * 0.12 : 0);
            const turned = ((((angle + Math.PI / 2) % TURN) + TURN) % TURN) / TURN;
            return { id, kind, isWaiting, isQuiet, ring, angle, x: center.x + Math.cos(angle) * radius * unit, y: center.y + Math.sin(angle) * radius * unit, litAt: mix(BEATS.sweep, BEATS.sweepEnd, turned), goAt: 0 };
        });
    }).sort((a, b) => a.litAt - b.litAt);
    finds.forEach((find, index) => (find.goAt = BEATS.unfold + (index / Math.max(1, finds.length - 1)) * SPREAD));
    addTags(finds, new Map(cards.map((card) => [card.id, card.title])), unit);
    return finds;
}

/** Where a find is right now on its way from the ring to its place on the map. */
export function stagedAt(find: Find, card: IntroCard, at: number, center: { x: number; y: number }, unit: number): Staged & { share: number } {
    const share = within(at, find.goAt, find.goAt + UNFOLD);
    const way = easeBoth(share);
    const size = easeBoth(within(share, 0.1, 1));
    const bow = Math.sin(Math.PI * way) * 46 * unit * (find.x < center.x ? 1 : -1);
    const { rect } = card;
    const [w, h] = [mix(POINT * unit, rect.w, size), mix(POINT * unit, rect.h, size)];
    const x = mix(find.x, rect.x + rect.w / 2, way) + bow * 0.4;
    const y = mix(find.y, rect.y + rect.h / 2, way) + bow;
    return { x: x - w / 2, y: y - h / 2, w, h, share, opacity: card.isInView ? smooth(within(share, 0.14, 0.3)) : 0 };
}
