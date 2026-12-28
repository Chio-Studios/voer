/** How a card gets to its new place. */
export interface Move {
    /** Seconds until it sets off. */
    wait: number;
    /** How far it was when it set off. */
    way: number;
    /** It is lifted above the others, they only make room. */
    isCarried: boolean;
}

/** What moves of a card, in the units of the map. */
export interface Mover {
    world: { x: number; y: number };
    vx: number;
    vy: number;
    /** 0 to 1, how far it is lifted. */
    lift: number;
    move?: Move | undefined;
}

const WAVE = 0.032;
const LONGEST_WAIT = 0.16;
/** Speed of the spring, and how much it is held back. Below 1 it swings a little past its place. */
const STIFFNESS = 13;
const DAMPING = 0.76;
const STEP = 1 / 240;
const LIFTING = 15;
/** At this share of the way it is set down again. */
const SETS_DOWN = 0.3;

/** The cards that really changed places: all others are still in the same order among themselves. If two swap, it is the one that comes to the front. */
export function carried(before: string[], after: string[]): Set<string> {
    const placeOf = new Map(before.map((id, index) => [id, index]));
    const known = after.filter((id) => placeOf.has(id));
    const place = (id: string | undefined) => placeOf.get(id ?? '') ?? -1;
    const ends: string[] = [];
    const previous = new Map<string, string | undefined>();
    for (const id of known) {
        const at = ends.findIndex((end) => place(end) > place(id));
        const spot = at < 0 ? ends.length : at;
        previous.set(id, ends[spot - 1]);
        ends[spot] = id;
    }
    const stay = new Set<string>();
    for (let id = ends.at(-1); id !== undefined; id = previous.get(id)) stay.add(id);
    return new Set(known.filter((id) => !stay.has(id)));
}

/** The ones that make room set off one after the other. One that is already on its way simply gets another destination. */
export function setOff(movers: { item: Mover; goal: { x: number; y: number }; isCarried: boolean }[]): void {
    let turn = 0;
    for (const { item, goal, isCarried } of movers) {
        const isUnderWay = item.move !== undefined && item.move.wait <= 0;
        const wait = isCarried || isUnderWay ? 0 : Math.min(LONGEST_WAIT, ++turn * WAVE);
        item.move = { wait, way: Math.hypot(goal.x - item.world.x, goal.y - item.world.y), isCarried };
    }
}

/** One frame of the spring. Answers whether the card has arrived and lies flat again. */
export function swing(item: Mover, goal: { x: number; y: number }, seconds: number): boolean {
    const { move } = item;
    if (!move) return true;
    move.wait -= seconds;
    if (move.wait > 0) return false;
    for (let left = seconds; left > 1e-6; left -= STEP) {
        const step = Math.min(STEP, left);
        item.vx += (STIFFNESS ** 2 * (goal.x - item.world.x) - 2 * DAMPING * STIFFNESS * item.vx) * step;
        item.vy += (STIFFNESS ** 2 * (goal.y - item.world.y) - 2 * DAMPING * STIFFNESS * item.vy) * step;
        item.world = { ...item.world, x: item.world.x + item.vx * step, y: item.world.y + item.vy * step };
    }
    const rest = Math.hypot(goal.x - item.world.x, goal.y - item.world.y);
    const wanted = move.isCarried && rest > move.way * SETS_DOWN ? 1 : 0;
    item.lift += (wanted - item.lift) * (1 - Math.exp(-LIFTING * seconds));
    if (item.lift < 0.01 && wanted === 0) item.lift = 0;
    if (rest > 0.3 || Math.hypot(item.vx, item.vy) > 5 || item.lift > 0) return false;
    halt(item);
    return true;
}

export function halt(item: Mover): void {
    [item.vx, item.vy, item.lift, item.move] = [0, 0, 0, undefined];
}
