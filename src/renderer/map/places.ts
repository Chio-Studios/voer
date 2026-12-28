import type { SessionState } from '../../shared/types.ts';

/** The fixed order of the open sessions, and who has been waiting for an answer, the longest first. */
export interface Places {
    order: string[];
    waiting: string[];
    /** Nothing may move right now: these keep their place even if they have ended meanwhile. */
    staying?: ReadonlySet<string>;
    /** Who has taken over from whom while the app was running. After `/clear` a window goes on under a new id. */
    heirs?: ReadonlyMap<string, string>;
}

/** What counts for the place of a session. */
export interface Seat {
    id: string;
    state: SessionState;
    isOpen: boolean;
    startedAt: number;
    updatedAt: number;
    /** The window it runs in, that one stays. */
    window?: string;
    /** The session before `/clear`. Only known once something has been written in the new one. */
    previous?: string;
    /** Only for a session on another device. */
    device?: { id: string; isAway: boolean };
}

export const NO_PLACES: Places = { order: [], waiting: [] };

/** Right after a start, or while a session is resumed, it looks ended for a moment. */
const ENDED_FOR = 5000;
/** A question on a device that is gone longer than this can no longer be answered here. */
const AWAY_FOR = 60_000;
const MOST = 500;

const idsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []);

export function readPlaces(text: string | null): Places {
    try {
        const saved = JSON.parse(text ?? '{}') as Partial<Record<keyof Places, unknown>> | null;
        return { order: [...new Set(idsOf(saved?.order))], waiting: [...new Set(idsOf(saved?.waiting))] };
    } catch {
        return NO_PLACES;
    }
}

const isSame = (one: string[], other: string[]) => one.length === other.length && one.every((id, index) => id === other[index]);

/** Gives every open session a place of its own and keeps it. Activity does not count, only being opened, asking and ending. */
export class PlaceBook {
    places: Places;
    private readonly goneSince = new Map<string, number>();
    private readonly awaySince = new Map<string, number>();
    private readonly windows = new Map<string, string>();
    private heirs: ReadonlyMap<string, string> = new Map();

    constructor(places: Places) {
        this.places = places;
    }

    /** `isComplete`: everything has been read in. Before that nobody loses a place and nobody gets one. */
    update(seats: Seat[], isComplete: boolean, now: number): Places {
        const known = new Map(seats.map((seat) => [seat.id, seat]));
        const here = new Set(seats.flatMap(({ device }) => (device && !device.isAway ? [device.id] : [])));
        const isGone = (id: string) => {
            const seat = known.get(id);
            if (seat?.isOpen) return false;
            const at = id.indexOf('/');
            // Without a connection nobody knows whether it is still open there.
            return seat !== undefined || at < 0 || here.has(id.slice(0, at));
        };
        const inherited = isComplete ? this.inherit(seats, known) : this.places.order;
        const kept = inherited.filter((id) => !isComplete || !this.lasts(this.goneSince, id, isGone(id), now, ENDED_FOR));
        const placed = new Set(kept);
        const added = isComplete ? seats.filter(({ id, isOpen }) => isOpen && !placed.has(id)).sort((a, b) => a.startedAt - b.startedAt) : [];
        const order = [...kept, ...added.map(({ id }) => id)].slice(-MOST);
        const isAsking = ({ id, state, isOpen, device }: Seat) => {
            const isLost = this.lasts(this.awaySince, id, device?.isAway === true, now, AWAY_FOR);
            return isOpen && state === 'asks' && !isLost;
        };
        const asking = new Map(seats.filter(isAsking).map((seat) => [seat.id, seat]));
        const before = this.places.waiting.filter((id) => asking.has(id) || (!known.has(id) && placed.has(id)));
        const newly = [...asking.values()].filter(({ id }) => !before.includes(id)).sort((a, b) => a.updatedAt - b.updatedAt);
        const waiting = [...before, ...newly.map(({ id }) => id)];
        if (!isSame(order, this.places.order) || !isSame(waiting, this.places.waiting)) this.places = { order, waiting, heirs: this.heirs };
        return this.places;
    }

    /** Whoever goes on in the window of another one, or after it, gets its place. */
    private inherit(seats: Seat[], known: Map<string, Seat>): string[] {
        const { order } = this.places;
        const fresh = new Map<string, string>();
        for (const { id, isOpen, window, previous } of seats) {
            if (!isOpen) continue;
            const before = [window && this.windows.get(window), previous].find((old) => old && old !== id && order.includes(old) && !known.get(old)?.isOpen && !fresh.has(old));
            if (before) fresh.set(before, id);
            if (window) this.windows.set(window, id);
        }
        if (fresh.size === 0) return order;
        this.heirs = new Map([...this.heirs, ...fresh]);
        const heirs = new Set(fresh.values());
        return order.flatMap((id) => fresh.get(id) ?? (heirs.has(id) ? [] : [id]));
    }

    /** Whether something has been so for long enough. */
    private lasts(since: Map<string, number>, id: string, isSo: boolean, now: number, long: number): boolean {
        if (!isSo) {
            since.delete(id);
            return false;
        }
        const start = since.get(id) ?? now;
        since.set(id, start);
        return now - start >= long;
    }
}

/** The place a card was given by hand goes over to its heir. */
export function passOn<Spot>(moved: Record<string, Spot>, from: string, to: string): Record<string, Spot> {
    const { [from]: spot, ...others } = moved;
    return spot === undefined ? moved : { [to]: spot, ...others };
}

const last = Number.MAX_SAFE_INTEGER;

/** By their fixed place. Whoever has none yet comes last, in the order given. */
export function inOrder<Node extends { id: string }>(nodes: Node[], order: string[]): Node[] {
    const place = new Map(order.map((id, index) => [id, index]));
    return nodes.toSorted((a, b) => (place.get(a.id) ?? last) - (place.get(b.id) ?? last));
}

interface Placed {
    id: string;
    state?: SessionState;
    lead?: string;
    isOpen: boolean;
}

/** Who asks first, then all open ones on their places. Workers follow in the order of their sessions, they come and go and must not push anyone aside. Last the ended ones in the order they come in. */
export function seated<Node extends Placed>(nodes: Node[], { order, waiting, staying }: Places): { open: Node[]; asking: Node[]; workers: Node[]; ended: Node[] } {
    const ids = new Set(nodes.map(({ id }) => id));
    const asked = new Set(waiting);
    const isOpen = (node: Node) => node.isOpen || staying?.has(node.id) === true;
    const isAsking = (node: Node) => asked.has(node.id) || (!staying && node.state === 'asks');
    const team = Map.groupBy(nodes, ({ lead }) => (lead && ids.has(lead) ? lead : ''));
    const leads = team.get('') ?? [];
    const open = inOrder(leads.filter(isOpen), order);
    const asking = inOrder(open.filter(isAsking), waiting);
    const seats = [...asking, ...open.filter((node) => !isAsking(node))];
    const ended = leads.filter((node) => !isOpen(node));
    return { open: seats, asking, workers: [...seats, ...ended].flatMap(({ id }) => inOrder(team.get(id) ?? [], order)), ended };
}
