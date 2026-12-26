import { sounds, zoomSound } from '../lib/sound.ts';
import { approach } from './attention.ts';
import { toScreen } from './draw.ts';
import type { MapCamera } from './MapCamera.ts';
import { centerOf, type Hooks, type Item } from './scene.ts';

/** From this share of the width on a card becomes a window, a little below it a window becomes a card again. */
const WINDOW_AT = 0.44;
export const CARD_AT = 0.42;
/** From here on one can work in the window, below it the wheel zooms and a click makes it large. */
const LIVE_AT = 0.9;
/** How much of the width a card fills when its surroundings are visible. */
export const AROUND = 0.36;

interface WindowAccess {
    camera: MapCamera;
    hooks: Pick<Hooks, 'onStage' | 'onLeave'>;
    itemOf: (id: string) => Item | undefined;
    isTable: () => boolean;
    request: () => void;
}

/** The open window in front of the map: the last zoom level of its card. Without a place there, for example in the table, it zooms on its own. */
export class HeldWindow {
    /** If the window fills everything, the map behind it rests. */
    isAsleep = false;
    private held: { id: string; alone: number; aloneGoal: number } | undefined;
    private isFollowing = false;
    private last = '';
    private readonly access: WindowAccess;

    constructor(access: WindowAccess) {
        this.access = access;
    }

    get id(): string | undefined {
        return this.held?.id;
    }

    get isOpen(): boolean {
        return this.held !== undefined;
    }

    get item(): Item | undefined {
        return this.held && !this.access.isTable() ? this.access.itemOf(this.held.id) : undefined;
    }

    /** How large the open window currently is, 1 fills the area. */
    get share(): number {
        const { item } = this;
        return this.isAsleep ? 1 : item ? Math.min(1, this.access.camera.shareOf(item.world)) : (this.held?.alone ?? 0);
    }

    isBigEnough(share: number): boolean {
        return share >= WINDOW_AT;
    }

    take(id: string): void {
        this.held = { id, alone: 1, aloneGoal: 1 };
    }

    /** If the window did not come by zooming, the camera stands in front of it at once. */
    settleIn(share = 1): void {
        const { camera } = this.access;
        const { item } = this;
        if (item) camera.spot = camera.fitting(item.world, share);
    }

    drop(): void {
        this.held = undefined;
        this.isAsleep = false;
        this.last = '';
        this.access.hooks.onStage(undefined);
    }

    /** With the fingers or the mouse wheel. It stays at whatever size the hand leaves it. */
    zoom(step: number): void {
        const { held, item } = this;
        const { camera } = this.access;
        if (!held) return;
        // Meanwhile the card may have moved on the map.
        if (this.isAsleep && !camera.goal) this.settleIn();
        this.isAsleep = false;
        if (item) {
            const full = camera.fitting(item.world, 1);
            const z = Math.min(full.z, Math.max(1, camera.aim.z * Math.exp(step)));
            camera.follow(camera.towards(step < 0 ? camera.homeFor(item.world) : full, z), step > 0 ? held.id : undefined);
        } else {
            held.aloneGoal = Math.min(1, held.aloneGoal * Math.exp(step));
            this.isFollowing = true;
        }
        zoomSound(camera.aim.z);
        this.access.request();
    }

    /** Back to the surroundings of the card or all the way out. */
    shrink(isWhole: boolean): void {
        const { held, item } = this;
        const { camera } = this.access;
        if (!held) return;
        this.isAsleep = false;
        sounds.playPanelDock(false);
        if (item) camera.go(isWhole ? camera.homeFor(item.world) : camera.fitting(item.world, AROUND));
        else held.aloneGoal = 0;
        this.isFollowing = false;
        this.access.request();
    }

    /** Keeps the window in front of the card matching it in size and place. */
    stage(seconds: number): boolean {
        const { held, item } = this;
        const { camera, hooks } = this.access;
        if (!held) return false;
        if (held.alone !== held.aloneGoal) {
            held.alone += (held.aloneGoal - held.alone) * approach(this.isFollowing ? 22 : 11, seconds);
            if (Math.abs(held.alone - held.aloneGoal) < 0.001) held.alone = held.aloneGoal;
        }
        const { share } = this;
        const isLeaving = share < CARD_AT && !(camera.goal && camera.arriving === held.id);
        if (isLeaving) {
            this.held = undefined;
            this.last = '';
            hooks.onStage(undefined);
            hooks.onLeave();
            if (this.access.isTable()) camera.spot = camera.home;
            return true;
        }
        if (share >= 0.999 && !camera.goal) {
            this.isAsleep = true;
            this.last = '';
            hooks.onStage(undefined);
            return false;
        }
        const middle = item && centerOf(item.world);
        const center = middle ? toScreen(camera.view, middle.x, middle.y) : { x: camera.size.width / 2, y: camera.size.height / 2 };
        const isMoving = camera.goal !== undefined || held.alone !== held.aloneGoal;
        const now = `${share} ${center.x} ${center.y} ${isMoving}`;
        if (now === this.last) return false;
        this.last = now;
        hooks.onStage({ share, ...center, isMoving, isLive: !isMoving && share >= LIVE_AT });
        return true;
    }
}
