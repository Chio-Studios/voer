import { approach } from './attention.ts';
import type { View } from './draw.ts';
import type { Rect } from './layouts.ts';

export interface CameraSpot {
    x: number;
    y: number;
    z: number;
}

/** Where the map is looking right now, and the flight to the next destination. */
export class MapCamera {
    size = { width: 1, height: 1 };
    /** Area the cards lie on; wider than the window if it is panned sideways. */
    world = { width: 1, height: 1 };
    spot: CameraSpot = { x: 0, y: 0, z: 1 };
    /** Left edge last panned to; that is where a window returns to. */
    private restLeft = 0;
    goal: CameraSpot | undefined;
    /** The hand is zooming right now, the camera glides after it. */
    isFollowing = false;
    /** Card the camera is currently flying to in order to open it. */
    arriving: string | undefined;

    get view(): View {
        return { ...this.size, camera: this.spot };
    }

    get home(): CameraSpot {
        return { x: this.withinX(this.restLeft + this.size.width / 2), y: this.size.height / 2, z: 1 };
    }

    /** So far out that everything is visible at once. */
    get widest(): number {
        return this.size.width / this.world.width;
    }

    /** Back to the map, to where this place is visible. */
    homeFor({ x, w }: Rect): CameraSpot {
        const half = this.size.width / 2;
        const [least, most] = [x + w - half, x + half];
        if (least <= most) this.restLeft = Math.min(most, Math.max(least, this.home.x)) - half;
        return this.home;
    }

    toStart(): void {
        this.restLeft = 0;
    }

    rest(): void {
        if (Math.abs(this.spot.z - 1) < 0.05) this.restLeft = this.spot.x - this.size.width / 2;
    }

    slide(distance: number): void {
        this.goal = undefined;
        this.spot = { ...this.spot, x: this.withinX(this.spot.x + distance / this.spot.z, this.spot.z) };
    }

    /** When zooming out a wide map stays in view instead of slipping sideways. */
    inside(spot: CameraSpot): CameraSpot {
        if (this.world.width <= this.size.width || spot.z >= 1) return spot;
        return { x: this.withinX(spot.x, spot.z), y: this.size.height / 2, z: spot.z };
    }

    private withinX(x: number, z = 1): number {
        const half = this.size.width / 2 / z;
        return half * 2 >= this.world.width ? this.world.width / 2 : Math.min(this.world.width - half, Math.max(half, x));
    }

    fitting(rect: Rect, share: number, whole = false): CameraSpot {
        const byWidth = (this.size.width * share) / rect.w;
        return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, z: whole ? Math.min(byWidth, (this.size.height * share) / rect.h) : byWidth };
    }

    /** How much of the width a place currently fills. */
    shareOf(rect: Rect): number {
        return (rect.w * this.spot.z) / this.size.width;
    }

    go(goal: CameraSpot): void {
        this.goal = goal;
        this.arriving = undefined;
        this.isFollowing = false;
    }

    /** Glides after the hand and stops exactly where it stops. */
    follow(goal: CameraSpot, arriving?: string): void {
        this.goal = goal;
        this.arriving = arriving;
        this.isFollowing = true;
    }

    /** Where the hand has already zoomed to, even if the camera is not there yet. */
    get aim(): CameraSpot {
        return this.goal ?? this.spot;
    }

    /** Flies by itself, nobody is steering. */
    get isTravelling(): boolean {
        return this.goal !== undefined && !this.isFollowing;
    }

    /** The spot at this zoom on the straight way to a destination, so that in and out take the same path. */
    towards(goal: CameraSpot, z: number): CameraSpot {
        const { aim } = this;
        const span = 1 / aim.z - 1 / goal.z;
        const along = Math.abs(span) < 1e-9 ? 1 : Math.min(1, Math.max(0, (1 / aim.z - 1 / z) / span));
        return { x: aim.x + (goal.x - aim.x) * along, y: aim.y + (goal.y - aim.y) * along, z };
    }

    fly(seconds: number, isCalm: boolean): boolean {
        const { goal, spot } = this;
        if (!goal) return false;
        const share = isCalm ? 1 : approach(this.isFollowing ? 22 : 11, seconds);
        const z = Math.exp(Math.log(spot.z) + (Math.log(goal.z) - Math.log(spot.z)) * share);
        // This way the center moves in a straight line to the destination when zooming instead of swerving.
        const span = 1 / spot.z - 1 / goal.z;
        const along = Math.abs(span) < 1e-9 ? share : (1 / spot.z - 1 / z) / span;
        this.spot = { x: spot.x + (goal.x - spot.x) * along, y: spot.y + (goal.y - spot.y) * along, z };
        if (Math.abs(Math.log(goal.z / z)) > 0.001 || Math.hypot(goal.x - this.spot.x, goal.y - this.spot.y) * z > 0.5) return true;
        this.spot = goal;
        this.goal = undefined;
        this.arriving = undefined;
        this.isFollowing = false;
        return true;
    }
}
