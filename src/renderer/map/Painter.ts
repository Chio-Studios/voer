import { screenRect, smoothstep, type Lens } from './attention.ts';
import { drawGrid, drawGuides, drawReticle, drawTable, drawWires, pointOn, readPalette, toScreen, type Palette, type TableRow, type View, type Wire } from './draw.ts';
import type { Staged } from '../intro/finds.ts';
import type { CardState } from './card.ts';
import { isWaiting } from './graph.ts';
import { TABLE_HEAD, type Rect } from './layouts.ts';
import { isOpenFolder, type Item, type MapSurfaces, type Scene } from './scene.ts';
import { linkedTo, MAX_LIT, wiresOf } from './wiring.ts';

const PLAIN: CardState = { attention: 0, isPrimary: false, isNeighbor: false, isOpenFolder: false, isQuiet: false, lift: 0 };

/** How far the current on the connections has come. */
export interface Current {
    wires: Wire[];
    wave: number;
    strength: number;
}

/** Brings a scene to the screen: cards, labels and the two canvases. */
export class Painter {
    private readonly surfaces: MapSurfaces;
    private readonly pills: HTMLElement[] = [];
    private palette: Palette = readPalette();
    private isFrontEmpty = false;
    /** The grid as it was drawn last. It is thousands of dots and stays the same while only cards move. */
    private grid: { key: string; picture?: OffscreenCanvas } = { key: '' };

    constructor(surfaces: MapSurfaces) {
        this.surfaces = surfaces;
    }

    retheme(): void {
        this.palette = readPalette();
        this.grid = { key: '' };
    }

    resize({ width, height }: { width: number; height: number }): void {
        for (const canvas of [this.surfaces.back, this.surfaces.front]) {
            canvas.width = width * devicePixelRatio;
            canvas.height = height * devicePixelRatio;
        }
        this.grid = { key: '' };
        this.isFrontEmpty = false;
    }

    paint(scene: Scene, now: number): Current {
        const neighbors = linkedTo(scene);
        this.placeCards(scene, neighbors);
        for (const { x, y, element } of scene.labels) {
            const spot = toScreen(scene.camera.view, x, y);
            element.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
        }
        const current = this.paintBack(scene, now, neighbors);
        this.paintFront(scene, now);
        return current;
    }

    private placeStaged({ items }: Scene, staged: Map<string, Staged>): void {
        for (const [id, { card }] of items) {
            const place = staged.get(id);
            card.element.hidden = !place || place.opacity <= 0.004;
            if (!place || card.element.hidden) continue;
            if (!card.element.isConnected) this.surfaces.cards.append(card.element);
            card.element.style.opacity = String(place.opacity);
            card.place(place.x, place.y, place.w, place.h, PLAIN);
        }
    }

    private placeCards(scene: Scene, neighbors: Set<string>): void {
        const { items, camera, focused, staged } = scene;
        if (staged) return this.placeStaged(scene, staged);
        for (const item of items.values()) {
            const { element } = item.card;
            if (element.style.opacity) element.style.opacity = '';
            element.hidden = !item.isShown;
            if (!item.isShown) {
                item.card.dropShade();
                continue;
            }
            if (!element.isConnected) this.surfaces.cards.append(element);
            const place = screenRect(item);
            const box = place.w > camera.size.width * 1.5 ? clipped(place, camera.size) : place;
            item.card.place(box.x, box.y, box.w, box.h, { attention: item.attention, isPrimary: item.id === focused, isNeighbor: neighbors.has(item.id), isOpenFolder: isOpenFolder(item), isQuiet: focused !== undefined && !neighbors.has(item.id) && item.id !== focused, lift: item.lift });
        }
    }

    private surface(canvas: HTMLCanvasElement, { width, height }: { width: number; height: number }): CanvasRenderingContext2D | null {
        const context = canvas.getContext('2d');
        context?.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
        context?.clearRect(0, 0, width, height);
        return context;
    }

    private paintBack(scene: Scene, now: number, neighbors: Set<string>): Current {
        const { arrangement, camera, focused, items } = scene;
        const item = focused ? items.get(focused) : undefined;
        const wave = smoothstep((now - scene.focusedAt) / 420);
        const strength = item ? smoothstep((item.attention - 0.2) / 0.4) : 0;
        const context = this.surface(this.surfaces.back, camera.size);
        if (!context) return { wires: [], wave, strength };
        const pulse = { wave, time: now, strength, height: camera.size.height };
        this.paintGrid(context, arrangement.table ? { ...camera.view, camera: camera.home } : camera.view, scene.lens);
        if (arrangement.table) return { wires: this.paintTable(context, scene, item, neighbors, pulse), wave, strength };
        drawGuides(context, camera.view, arrangement, this.palette);
        const { wires, verbs } = wiresOf(scene);
        drawWires(context, wires, pulse, this.palette);
        this.paintPills(scene, strength > 0.3 && wave > 0.5 ? wires : [], verbs);
        return { wires, wave, strength };
    }

    private paintGrid(context: CanvasRenderingContext2D, view: View, lens: Lens): void {
        const { x, y, z } = view.camera;
        const key = lens.strength < 0.02 ? [x, y, z, view.width, view.height].join() : '';
        if (key === '' || key !== this.grid.key) {
            this.grid = { key };
            return drawGrid(context, view, lens, this.palette);
        }
        this.grid.picture ??= this.pictureOfGrid(view, lens);
        context.drawImage(this.grid.picture, 0, 0, view.width, view.height);
    }

    private pictureOfGrid(view: View, lens: Lens): OffscreenCanvas {
        const { width, height } = this.surfaces.back;
        const picture = new OffscreenCanvas(width, height);
        const context = picture.getContext('2d');
        context?.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
        if (context) drawGrid(context, view, lens, this.palette);
        return picture;
    }

    private paintTable(context: CanvasRenderingContext2D, scene: Scene, item: Item | undefined, neighbors: Set<string>, pulse: Parameters<typeof drawWires>[2]): Wire[] {
        const { arrangement, camera, items, options } = scene;
        const { table } = arrangement;
        if (!table) return [];
        const shown = [...items.values()].filter((entry) => entry.isShown);
        const rows = shown.map((entry): TableRow => ({ rect: entry.base, row: entry.row, score: entry.score, label: entry.node.scores[options.sort], tone: entry === item ? 'active' : neighbors.has(entry.id) ? 'linked' : 'quiet', isAlert: isWaiting(entry.node) }));
        const linked = item ? shown.filter((entry) => neighbors.has(entry.id)).slice(0, MAX_LIT) : [];
        const wires = linked.map((entry): Wire => ({ from: { x: table.right, y: item ? item.base.y + item.base.h / 2 : 0 }, to: { x: table.right, y: entry.base.y + entry.base.h / 2 }, side: 1, direction: 'out', isAlert: isWaiting(entry.node) }));
        const last = shown.reduce((bottom, entry) => Math.max(bottom, entry.base.y + entry.base.h), TABLE_HEAD);
        drawTable(context, camera.view, table, rows, last + 10, this.palette);
        drawWires(context, wires, { ...pulse, bus: table.rail - 14 }, this.palette);
        this.paintPills(scene, [], []);
        return wires;
    }

    /** Labels the glowing connections where there is room for it between the cards. */
    private paintPills({ items, focused }: Scene, wires: Wire[], verbs: string[]): void {
        const covered = [...items.values()].filter((item) => item.isShown && (item.id === focused || item.attention > 0.3)).map(screenRect);
        const taken: Rect[] = [];
        let used = 0;
        wires.forEach((wire, index) => {
            if (wire.direction === 'none' || Math.hypot(wire.to.x - wire.from.x, wire.to.y - wire.from.y) < 150) return;
            const text = `${wire.direction === 'out' ? '→' : '←'} ${verbs[index] ?? ''}`;
            const w = text.length * 6.6 + 14;
            const spot = [0.5, 0.62, 0.38, 0.74, 0.26].map((along) => pointOn(wire, along)).find(({ x, y }) => [...covered, ...taken].every((rect) => x + w / 2 < rect.x - 4 || x - w / 2 > rect.x + rect.w + 4 || y + 11 < rect.y || y - 11 > rect.y + rect.h));
            if (!spot) return;
            taken.push({ x: spot.x - w / 2, y: spot.y - 11, w, h: 22 });
            const pill = this.pills[used] ?? this.addPill();
            used++;
            pill.hidden = false;
            pill.className = `pill ${wire.isAlert ? 'alert' : wire.direction}`;
            if (pill.textContent !== text) pill.textContent = text;
            pill.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px) translate(-50%, -50%)`;
        });
        for (const pill of this.pills.slice(used)) pill.hidden = true;
    }

    private addPill(): HTMLElement {
        const pill = document.createElement('div');
        this.surfaces.pills.append(pill);
        this.pills.push(pill);
        return pill;
    }

    private paintFront({ items, focused, lens, arrangement, camera }: Scene, now: number): void {
        const item = focused ? items.get(focused) : undefined;
        const target = item?.isShown ? item : undefined;
        const isEmpty = !target && lens.strength <= 0.02;
        if (isEmpty && this.isFrontEmpty) return;
        this.isFrontEmpty = isEmpty;
        const context = this.surface(this.surfaces.front, camera.size);
        if (context) drawReticle(context, lens, target && screenRect(target), target?.attention ?? 0, target ? isWaiting(target.node) : false, !arrangement.table && camera.spot.z < 3, now, this.palette);
    }
}

/** Very close up a card gets tens of thousands of pixels large; only the part around the visible area is drawn. */
function clipped({ x, y, w, h }: Rect, { width, height }: { width: number; height: number }): Rect {
    const left = Math.max(x, -200);
    const top = Math.max(y, -200);
    return { x: left, y: top, w: Math.min(x + w, width + 200) - left, h: Math.min(y + h, height + 200) - top };
}
