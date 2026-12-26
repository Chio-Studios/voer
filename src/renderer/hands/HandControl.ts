import { errorText } from '../lib/api.ts';
import { notice } from '../lib/store.ts';
import { assignHands, Caliper, Clutch, handAround, inPixels, openness, Pinch, pinchRatio, reach, Smoother, toWindow, type Landmark, type Point, type SeenHand, type Side } from './geometry.ts';
import { HandMouse } from './HandMouse.ts';
import type { Camera } from './camera-choice.ts';
import { listCameras, openCamera, rememberCamera } from './cameras.ts';
import { findHands, prepareTracker } from './tracker.ts';
import { t } from '../../texts/index.ts';

/** From fully closed to fully open, reaches from the overview into a window. */
const ZOOM_RANGE = 16;
const ZOOM_LOCK = 'hand-zoom-lock';
const LOST_AFTER = 280;
const CUTOFF = 3;

/** What is visible right now, for the display above the interface. */
export interface HandPicture {
    points: Point[];
    role: 'zoom' | 'point';
    cursor: Point;
    isClosed: boolean;
    /** The hand is visible but has no effect right now. */
    isIdle: boolean;
}

export interface HandState {
    status: 'off' | 'loading' | 'on';
    /** The hand that zooms; the other one points and grabs. */
    zoomSide: Side;
    /** Locked by hand, then the grip does not zoom either. */
    isZoomLocked: boolean;
    cameras: Camera[];
    /** Id of the camera currently running. */
    camera: string;
}

interface Track {
    x: Smoother;
    y: Smoother;
    open: Smoother;
    ratio: Smoother;
    pinch: Pinch;
    caliper: Caliper;
    clutch: Clutch;
    seenAt: number;
}

const NOWHERE: Point = { x: 0, y: 0 };
const newTrack = (): Track => ({ x: new Smoother(CUTOFF, 0.007), y: new Smoother(CUTOFF, 0.007), open: new Smoother(2.4, 0.1), ratio: new Smoother(CUTOFF, 0.12), pinch: new Pinch(), caliper: new Caliper(), clutch: new Clutch(), seenAt: 0 });
const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Camera on, find hands, move the mouse. Off really means off: the camera is released. */
class HandControl {
    state: HandState = { status: 'off', zoomSide: 'left', isZoomLocked: localStorage.getItem(ZOOM_LOCK) === 'on', cameras: [], camera: '' };
    pictures: HandPicture[] = [];
    readonly video = document.createElement('video');
    private readonly mouse = new HandMouse();
    private readonly listeners = new Set<() => void>();
    private tracks: Partial<Record<Side, Track>> = {};
    private stream: MediaStream | undefined;
    private lastTime = 0;

    constructor() {
        this.video.muted = true;
        this.video.playsInline = true;
        navigator.mediaDevices.addEventListener('devicechange', () => this.stream && void this.readCameras());
    }

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    toggle = (): void => {
        if (this.state.status === 'off') void this.start();
        else this.stop();
    };

    toggleZoomLock = (): void => {
        const isZoomLocked = !this.state.isZoomLocked;
        localStorage.setItem(ZOOM_LOCK, isZoomLocked ? 'on' : 'off');
        this.update({ isZoomLocked });
    };

    swap = (): void => {
        this.releaseAll();
        this.update({ zoomSide: this.state.zoomSide === 'left' ? 'right' : 'left' });
    };

    choose = (id: string): void => {
        const camera = this.state.cameras.find((entry) => entry.id === id);
        if (!camera || id === this.state.camera) return;
        rememberCamera(camera);
        this.stop();
        void this.start();
    };

    stop = (): void => {
        for (const track of this.stream?.getTracks() ?? []) track.stop();
        this.stream = undefined;
        this.video.srcObject = null;
        this.releaseAll();
        this.update({ status: 'off' });
    };

    private async start(): Promise<void> {
        this.update({ status: 'loading' });
        try {
            const stream = await openCamera();
            // Whoever turns it off while loading does not want a camera picture afterwards.
            if (this.state.status !== 'loading') return stream.getTracks().forEach((track) => track.stop());
            this.stream = stream;
            stream.getVideoTracks()[0]?.addEventListener('ended', this.stop);
            this.video.srcObject = stream;
            await this.readCameras();
            await Promise.all([this.video.play(), prepareTracker()]);
            if (this.stream !== stream) return;
            this.watch(stream);
        } catch (error) {
            this.stop();
            notice(t.overview.cameraDoesNotWork(errorText(error)));
        }
    }

    /** Names only exist once the camera is allowed. */
    private async readCameras(): Promise<void> {
        const cameras = await listCameras();
        this.update({ cameras, camera: this.stream?.getVideoTracks()[0]?.getSettings().deviceId ?? '' });
    }

    private watch(stream: MediaStream): void {
        this.video.requestVideoFrameCallback(async (now) => {
            if (this.stream !== stream) return;
            try {
                this.lastTime = Math.max(this.lastTime + 1, Math.round(now));
                const hands = await findHands(this.video, this.lastTime);
                if (this.stream !== stream) return;
                // The first frame takes seconds, before that the control seems broken.
                if (this.state.status === 'loading') this.update({ status: 'on' });
                this.follow(hands, now);
            } catch (error) {
                this.stop();
                return notice(t.overview.handControlEnded(errorText(error)));
            }
            this.watch(stream);
        });
    }

    private follow(hands: SeenHand[], now: number): void {
        const found = assignHands(hands);
        const { zoomSide } = this.state;
        this.pictures = [];
        for (const side of ['left', 'right'] as const) {
            const hand = found[side];
            const track = this.tracks[side];
            if (hand) {
                const current = track ?? newTrack();
                this.tracks[side] = current;
                current.seenAt = now;
                this.pictures.push(side === zoomSide ? this.zoom(hand.points, current, now) : this.point(hand.points, current, now));
            } else if (track && now - track.seenAt > LOST_AFTER) this.release(side);
        }
    }

    private place(points: Landmark[], track: Track, now: number): { onScreen: Point[]; cursor: Point; real: Landmark[] } {
        const video = { width: this.video.videoWidth || 640, height: this.video.videoHeight || 480 };
        const between = middle(points[4] ?? NOWHERE, points[8] ?? NOWHERE);
        const tip = toWindow(between, { width: innerWidth, height: innerHeight });
        const inside = (value: number, most: number) => Math.min(most - 2, Math.max(2, value));
        const cursor = { x: inside(track.x.next(now, tip.x), innerWidth), y: inside(track.y.next(now, tip.y), innerHeight) };
        const onScreen = handAround(cursor, points, between, video.width / video.height, innerHeight);
        return { onScreen, cursor, real: inPixels(points, video.width, video.height) };
    }

    private zoom(points: Landmark[], track: Track, now: number): HandPicture {
        const { onScreen, cursor, real } = this.place(points, track, now);
        const open = track.open.next(now, openness(real));
        const isActive = track.clutch.next(now, reach(real)) && !this.state.isZoomLocked;
        // After every release the measure starts anew, so the hand can regrip without the zoom jumping.
        if (!isActive) track.caliper = new Caliper();
        const moved = isActive ? track.caliper.next(open) : 0;
        if (moved) this.mouse.zoom(cursor, ZOOM_RANGE ** moved);
        return { points: onScreen, role: 'zoom', cursor, isClosed: false, isIdle: !isActive };
    }

    private point(points: Landmark[], track: Track, now: number): HandPicture {
        const { onScreen, cursor, real } = this.place(points, track, now);
        const turn = track.pinch.next(track.ratio.next(now, pinchRatio(real)));
        this.mouse.move(cursor);
        if (turn === 'down') this.mouse.down(cursor);
        else if (turn === 'up') this.mouse.up();
        return { points: onScreen, role: 'point', cursor, isClosed: track.pinch.isClosed, isIdle: false };
    }

    private release(side: Side): void {
        if (!this.tracks[side]) return;
        delete this.tracks[side];
        if (side !== this.state.zoomSide) this.mouse.leave();
    }

    private releaseAll(): void {
        this.release('left');
        this.release('right');
        this.pictures = [];
    }

    private update(patch: Partial<HandState>): void {
        this.state = { ...this.state, ...patch };
        for (const listener of this.listeners) listener();
    }
}

export const handControl = new HandControl();
