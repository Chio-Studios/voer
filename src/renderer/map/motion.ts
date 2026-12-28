import { approach, attentionGoals, part, smoothstep } from './attention.ts';
import { toScreen } from './draw.ts';
import { halt, swing } from './moves.ts';
import { ROW, ROW_GAP, TABLE_HEAD, type Rect } from './layouts.ts';
import { isOpenFolder, isWide, ROW_BLOOM, type Item, type Scene } from './scene.ts';

/** The row in view gets the space, all others move on like a liquid. */
function tableRows({ items, options, arrangement, focused }: Scene, scroll: number, seconds: number): Map<string, Rect> {
    const share = approach(options.speed * 0.7, seconds);
    const places = new Map<string, Rect>();
    const frame = arrangement.table;
    let y = TABLE_HEAD + 8 - scroll;
    for (const item of [...items.values()].sort((a, b) => a.row - b.row)) {
        const goal = item.id === focused && options.lens ? 1 : 0;
        item.mass += (goal - item.mass) * share;
        if (Math.abs(goal - item.mass) < 0.002) item.mass = goal;
        const h = ROW + ROW_BLOOM * smoothstep(item.mass);
        places.set(item.id, { x: frame?.cardLeft ?? 0, y, w: frame?.cardWidth ?? 0, h });
        y += h + ROW_GAP;
    }
    return places;
}

interface Settling {
    scroll: number;
    seconds: number;
    isCalm: boolean;
    /** What the mouse is dragging stays with it. */
    dragged: Item | undefined;
}

/** Lets the cards glide to their new place after rearranging. */
export function settle(scene: Scene, { scroll, seconds, isCalm, dragged }: Settling): boolean {
    const share = isCalm ? 1 : approach(9, seconds);
    const table = scene.arrangement.table ? tableRows(scene, scroll, seconds) : undefined;
    let isMoving = false;
    for (const [id, item] of scene.items) {
        const goal = table?.get(id) ?? scene.arrangement.targets.get(id)?.rect;
        if (!goal || dragged === item) continue;
        if (isCalm || table) halt(item);
        const { world } = item;
        const gap = Math.abs(goal.x - world.x) + Math.abs(goal.y - world.y) + Math.abs(goal.w - world.w) + Math.abs(goal.h - world.h);
        if (item.move) {
            const size = { w: world.w + (goal.w - world.w) * share, h: world.h + (goal.h - world.h) * share };
            if (swing(item, goal, seconds)) item.world = { ...goal };
            else item.world = { ...item.world, ...size };
            isMoving = true;
            continue;
        }
        if (gap < 0.05) {
            item.world = { ...goal };
            continue;
        }
        isMoving = true;
        // An unfolding row and its neighbors have to run in step, otherwise they overlap.
        const pull = table && gap < ROW_BLOOM * 1.2 && Math.abs(goal.x - world.x) < 1 ? 1 : share;
        item.world = { x: world.x + (goal.x - world.x) * pull, y: world.y + (goal.y - world.y) * pull, w: world.w + (goal.w - world.w) * pull, h: world.h + (goal.h - world.h) * pull };
    }
    return isMoving;
}

/** What is in view and grows along. Everything else keeps its plain size. */
function placeItems({ items, arrangement, camera }: Scene): Item[] {
    const isTable = arrangement.table !== undefined;
    const { size, view } = camera;
    const visible: Item[] = [];
    for (const item of items.values()) {
        const { world } = item;
        const corner = isTable ? world : toScreen(view, world.x, world.y);
        const scale = isTable ? 1 : camera.spot.z;
        item.base = { x: corner.x, y: corner.y, w: world.w * scale, h: world.h * scale };
        const parent = item.parent ? items.get(item.parent) : undefined;
        const isInView = item.base.x < size.width && item.base.y < size.height && item.base.x + item.base.w > 0 && item.base.y + item.base.h > 0;
        item.isShown = isInView && (!item.parent || (parent !== undefined && parent.isShown && isWide(parent)));
        if (item.isShown && !isOpenFolder(item)) visible.push(item);
        else [item.attention, item.dx, item.dy, item.w, item.h] = [0, 0, 0, item.base.w, item.base.h];
    }
    return visible;
}

/** Size and place of every visible card on the screen, including lens and displacement. */
export function spread(scene: Scene, seconds: number): boolean {
    const { arrangement, options, lens, camera, focused } = scene;
    const isTable = arrangement.table !== undefined;
    const visible = placeItems(scene);
    const share = approach(options.speed, seconds);
    const goals = isTable ? visible.map((item) => (item.id === focused ? 1 : 0)) : attentionGoals(visible, lens, options.lens ? focused : undefined);
    let isMoving = false;
    visible.forEach((item, index) => {
        const goal = goals[index] ?? 0;
        const step = (goal - item.attention) * share;
        item.attention = Math.abs(step) < 0.0008 ? goal : item.attention + step;
        if (item.attention !== goal) isMoving = true;
        const grown = isTable || item.attention < 0.06 ? 0 : (item.attention - 0.06) / 0.94;
        item.w = item.base.w + Math.max(0, item.bloom.w - item.base.w) * grown ** 0.9;
        item.h = item.base.h + Math.max(0, item.bloom.h - item.base.h) * grown ** 1.1;
    });
    const center = focused ? visible.find((item) => item.id === focused) : undefined;
    return part(visible, isTable ? undefined : center, camera.size, approach(options.speed * 1.15, seconds)) || isMoving;
}

/** The card that can be opened closest to a point of the world. */
export function closestTo(x: number, y: number, items: Iterable<Item>): Item | undefined {
    let best: { item: Item; distance: number } | undefined;
    for (const item of items) {
        if (!item.node.view) continue;
        const { world } = item;
        const distance = Math.hypot(Math.max(world.x - x, 0, x - world.x - world.w), Math.max(world.y - y, 0, y - world.y - world.h));
        if (!best || distance < best.distance) best = { item, distance };
    }
    return best?.item;
}

/** The next card in a direction, in the table the next row. */
export function neighborOf(from: Item, items: Item[], dx: number, dy: number, isTable: boolean): Item | undefined {
    if (isTable) return items.find((item) => item.row === from.row + (dy || dx));
    const [x, y] = [from.base.x + from.base.w / 2, from.base.y + from.base.h / 2];
    let best: { item: Item; distance: number } | undefined;
    for (const item of items) {
        const [toX, toY] = [item.base.x + item.base.w / 2 - x, item.base.y + item.base.h / 2 - y];
        const along = toX * dx + toY * dy;
        const across = Math.abs(toX * dy) + Math.abs(toY * dx);
        // Only what lies more in the direction than beside it, otherwise the view jumps sideways.
        if (item === from || along <= 4 || across > along * 2) continue;
        const distance = along + across * 2.2;
        if (!best || distance < best.distance) best = { item, distance };
    }
    return best?.item;
}
