import { sounds, zoomSound } from '../lib/sound.ts';
import { approach, smoothstep } from './attention.ts';
import { toScreen } from './draw.ts';
import type { MapCamera } from './MapCamera.ts';
import { centerOf, type Hooks, type Item, type Stage } from './scene.ts';

/** From this share of the width on a card becomes a window, a little below it a window becomes a card again. */
const WINDOW_AT = 0.44;
export const CARD_AT = 0.42;
/** When it flies by itself, card and window go over into each other on this part of the way. Under the hand it is decided sooner. */
const FADES_OVER = 0.3;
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

/** Without a card in view the window only comes a little closer while it appears. */
const CLOSE_BY = 0.94;

/** The open window in front of the map: the last zoom level of its card. In the table it grows out of its row, and without any place it appears calmly. */
export class HeldWindow {
    /** If the window fills everything, the map behind it rests. */
    isAsleep = false;
    /** `isWaiting`: it is still being built and lies invisibly on its card. `isAway`: its card is scrolled out of view. */
    private held: { id: string; alone: number; aloneGoal: number; isWaiting: boolean; isAway: boolean; last?: Stage } | undefined;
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
        return this.held && !this.held.isAway && !this.access.isTable() ? this.access.itemOf(this.held.id) : undefined;
    }

    /** Nobody could follow a window to a place outside the picture. */
    private isOutOfView(id: string): boolean {
        const item = this.access.isTable() ? undefined : this.access.itemOf(id);
        if (!item) return false;
        const { y } = centerOf(item.world);
        return y < 0 || y > this.access.camera.size.height;
    }

    /** How large the open window currently is, 1 fills the area. */
    get share(): number {
        const { item } = this;
        return this.isAsleep ? 1 : item ? Math.min(1, this.access.camera.shareOf(item.world)) : (this.held?.alone ?? 0);
    }

    isBigEnough(share: number): boolean {
        return share >= WINDOW_AT;
    }

    /** `isGrowing`: it begins as its card and becomes large from there. */
    take(id: string, isGrowing = false): void {
        this.held = { id, alone: isGrowing ? CARD_AT : 1, aloneGoal: 1, isWaiting: isGrowing, isAway: isGrowing && this.isOutOfView(id) };
        this.isAsleep = false;
        this.isFollowing = false;
    }

    /** The same window, but its session goes on under another id. Nothing moves. */
    rename(id: string): void {
        if (this.held) this.held.id = id;
    }

    get isWaiting(): boolean {
        return this.held?.isWaiting === true;
    }

    /** On its way back to the card. */
    get isReturning(): boolean {
        return this.held !== undefined && this.held.aloneGoal < 1;
    }

    /** It is there, now it may become visible. */
    setOff(): void {
        if (this.held) Object.assign(this.held, { isWaiting: false, aloneGoal: 1 });
    }

    /** 0 on the card, 1 large. Only for a window without a place to zoom to. */
    get grown(): number {
        return Math.min(1, Math.max(0, ((this.held?.alone ?? 1) - CARD_AT) / (1 - CARD_AT)));
    }

    /** Where the window comes from if the camera does not bring it: its row in the table, otherwise the middle. */
    private get source(): { share: number; x: number; y: number } {
        const { width, height } = this.access.camera.size;
        const row = this.held && this.access.isTable() ? this.access.itemOf(this.held.id) : undefined;
        const isInView = row !== undefined && row.base.y > 0 && row.base.y < height;
        return isInView ? { share: row.base.w / width, x: row.base.x + row.base.w / 2, y: row.base.y + row.base.h / 2 } : { share: CLOSE_BY, x: width / 2, y: height / 2 };
    }

    /** If the window did not come by zooming, the camera stands in front of it at once. */
    settleIn(share = 1): void {
        const { camera } = this.access;
        const { item } = this;
        if (!item) return;
        camera.goal = undefined;
        camera.spot = camera.fitting(item.world, share);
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
        const { held } = this;
        const { camera } = this.access;
        if (!held) return;
        // Only decided while it is large, on the way it would be a leap.
        if (this.isAsleep) {
            held.alone = 1;
            held.isAway = this.isOutOfView(held.id);
            if (held.isAway) camera.spot = camera.home;
        }
        const { item } = this;
        this.isAsleep = false;
        sounds.playPanelDock(false);
        if (item) camera.go(isWhole ? camera.homeFor(item.world) : camera.fitting(item.world, AROUND));
        // Always, the card may vanish on the way.
        held.aloneGoal = CARD_AT * 0.9;
        this.isFollowing = false;
        this.access.request();
    }

    /** Keeps the window in front of the card matching it in size and place. */
    stage(seconds: number): boolean {
        const { held, item } = this;
        const { camera, hooks } = this.access;
        if (!held) return false;
        if (held.isWaiting) {
            hooks.onStage({ share: CARD_AT, x: camera.size.width / 2, y: camera.size.height / 2, isMoving: true, isLive: false, opacity: 0 });
            return false;
        }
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
            held.alone = held.aloneGoal = 1;
            this.last = '';
            hooks.onStage(undefined);
            return false;
        }
        // Its card has vanished on the way back: it stays where it is and fades.
        if (!item && held.last && this.isReturning) {
            hooks.onStage({ ...held.last, isMoving: true, isLive: false, opacity: Math.min(held.last.opacity ?? 1, smoothstep(this.grown / 0.4)) });
            return true;
        }
        const place = item ? undefined : this.source;
        const middle = item && centerOf(item.world);
        const { width, height } = camera.size;
        const { grown } = this;
        const center = middle ? toScreen(camera.view, middle.x, middle.y) : { x: place ? place.x + (width / 2 - place.x) * grown : width / 2, y: place ? place.y + (height / 2 - place.y) * grown : height / 2 };
        const isMoving = camera.goal !== undefined || held.alone !== held.aloneGoal;
        const now = `${share} ${center.x} ${center.y} ${isMoving}`;
        if (now === this.last) return false;
        this.last = now;
        const stage: Stage = { share: place ? place.share + (1 - place.share) * grown : share, ...center, isMoving, isLive: !isMoving && share >= LIVE_AT, ...(place ? { opacity: smoothstep(grown / 0.4), isAlone: true } : camera.isTravelling ? { opacity: smoothstep((share - CARD_AT) / FADES_OVER) } : {}) };
        held.last = item && stage;
        hooks.onStage(stage);
        return true;
    }
}
