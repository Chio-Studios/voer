import { panFor, sounds } from '../lib/sound.ts';
import type { Rect } from './layouts.ts';
import type { CameraSpot } from './MapCamera.ts';
import { halt } from './moves.ts';
import { isOpenFolder, type Hooks, type Item, type Scene } from './scene.ts';

const CLICK_SLOP = 5;

interface Grip {
    button: number;
    x: number;
    y: number;
    camera: CameraSpot;
    scroll: number;
    moved: number;
    item: Item | undefined;
    /** Moves the card underneath instead of the whole area. */
    isMove: boolean;
    /** Place of the card when the dragging began. */
    world?: Rect;
    /** Widget that was last swapped with. */
    over?: string;
    slots?: { id: string; rect: Rect }[];
}

interface DragAccess {
    box: HTMLElement;
    hooks: Pick<Hooks, 'onSwap' | 'onMove'>;
    scene: () => Scene;
    scrollTo: (scroll: number) => void;
    onClick: (id: string) => void;
}

/** Dragging with the mouse: the whole map, a single card or a widget onto another's place. */
export class MapDrag {
    private grip: Grip | undefined;
    private readonly access: DragAccess;

    constructor(access: DragAccess) {
        this.access = access;
    }

    get isActive(): boolean {
        return this.grip !== undefined;
    }

    get item(): Item | undefined {
        return this.grip?.item;
    }

    begin(event: PointerEvent, item: Item | undefined, isMove: boolean, scroll: number): void {
        this.grip = { button: event.button, x: event.clientX, y: event.clientY, camera: this.access.scene().camera.spot, moved: 0, item, scroll, isMove };
    }

    /** `isFixed`: an open window is in front, then nothing moves. The answer says whether a redraw is needed. */
    move(event: PointerEvent, isFixed: boolean): boolean {
        const { grip } = this;
        if (!grip) return false;
        const { arrangement, camera, options } = this.access.scene();
        const [dx, dy] = [event.clientX - grip.x, event.clientY - grip.y];
        grip.moved = Math.max(grip.moved, Math.hypot(dx, dy));
        if (grip.moved < CLICK_SLOP || isFixed) return false;
        this.access.box.classList.add('dragging');
        if (arrangement.table) {
            this.access.scrollTo(grip.scroll - dy);
            return true;
        }
        const { item } = grip;
        if (grip.isMove && options.layout === 'map' && item && !item.parent && !isOpenFolder(item)) {
            const pan = panFor(event.clientX, camera.size.width);
            if (grip.world) sounds.playDragMove(Math.hypot(event.movementX, event.movementY), pan);
            else sounds.playDragPickup(item, pan);
            if (!grip.world) halt(item);
            grip.world ??= { ...item.world };
            item.world = { ...grip.world, x: grip.world.x + dx / camera.spot.z, y: grip.world.y + dy / camera.spot.z };
            if (item.node.kind === 'tool') this.swapUnder(event, grip, item);
        } else camera.spot = { ...grip.camera, x: grip.camera.x - dx / grip.camera.z, y: grip.camera.y - dy / grip.camera.z };
        return true;
    }

    /** If the dragged widget lies above another one, both swap. The places from the beginning count, otherwise they would jump back and forth while dragging. */
    private swapUnder(event: PointerEvent, grip: Grip, moved: Item): void {
        const { arrangement, items, camera } = this.access.scene();
        const { spot, size } = camera;
        grip.slots ??= [...arrangement.targets].filter(([id]) => items.get(id)?.node.kind === 'tool').map(([id, { rect }]) => ({ id, rect }));
        const box = this.access.box.getBoundingClientRect();
        const x = (event.clientX - box.left - size.width / 2) / spot.z + spot.x;
        const y = (event.clientY - box.top - size.height / 2) / spot.z + spot.y;
        const over = grip.slots.find(({ rect }) => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h)?.id;
        if (!over || over === (grip.over ?? moved.id)) return;
        grip.over = over;
        this.access.hooks.onSwap(moved.id, over);
    }

    /** Let go: a short press is a click, otherwise the card stays where it is now. */
    end(): boolean {
        const { grip } = this;
        this.grip = undefined;
        this.access.box.classList.remove('dragging');
        if (!grip) return false;
        const { item } = grip;
        if (item && grip.button === 0 && grip.moved < CLICK_SLOP) this.access.onClick(item.id);
        else if (item && grip.world) this.drop(item);
        return true;
    }

    private drop(item: Item): void {
        const { arrangement, camera } = this.access.scene();
        const { width, height } = camera.world;
        const isWidget = item.node.kind === 'tool';
        if (isWidget) this.access.hooks.onSwap();
        sounds.playDragDrop(item, panFor(item.base.x, camera.size.width));
        const goal = isWidget ? undefined : arrangement.targets.get(item.id)?.rect;
        // Its place on the map and not how far it was moved, so that it stays there whatever happens around it.
        if (goal) this.access.hooks.onMove(item.id, { x: item.world.x / width, y: item.world.y / height, isPlace: true });
    }
}
