import type { Arrangement, Rect, TableFrame } from './layouts.ts';
import { ROW, TABLE_HEAD } from './layouts.ts';
import { smoothstep, type Lens } from './attention.ts';
import { t } from '../../texts/index.ts';

export interface Palette {
    accent: string;
    alert: string;
    blue: string;
    grid: string;
    muted: string;
    edge: string;
    sunken: string;
    theme: string;
}

export interface View {
    width: number;
    height: number;
    camera: { x: number; y: number; z: number };
}

export interface Wire {
    from: { x: number; y: number };
    to: { x: number; y: number };
    /** Curvature to the left or right. */
    side: 1 | -1;
    /** Away from the node in view, towards it, or neither. */
    direction: 'out' | 'in' | 'none';
    isAlert: boolean;
}

export function readPalette(): Palette {
    const style = getComputedStyle(document.querySelector('.map') ?? document.documentElement);
    const color = (name: string) => style.getPropertyValue(name).trim();
    return { accent: color('--accent'), alert: color('--alert'), blue: color('--blue'), grid: color('--grid-solid'), muted: color('--fg3'), edge: color('--edge'), sunken: color('--sunken'), theme: document.documentElement.dataset.theme ?? '' };
}

const GRID_BASE = 18;
const GRID_RATIO = 4;
const GRID_MIN = 11;

export const toScreen = ({ width, height, camera }: View, x: number, y: number) => ({ x: (x - camera.x) * camera.z + width / 2, y: (y - camera.y) * camera.z + height / 2 });

/** Dot grid with crosses; under the lens it gives way and glows, as if seen through glass. */
export function drawGrid(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, view: View, lens: Lens, palette: Palette): void {
    const { width, height, camera } = view;
    const level = Math.ceil(Math.log(GRID_MIN / (GRID_BASE * camera.z)) / Math.log(GRID_RATIO));
    const minor = GRID_BASE * GRID_RATIO ** level * camera.z;
    const major = minor * GRID_RATIO;
    const fade = Math.sqrt(Math.min(1, Math.max(0, Math.log(minor / GRID_MIN) / Math.log(GRID_RATIO))));
    const origin = toScreen(view, 0, 0);
    const bend = (x: number, y: number) => {
        const [dx, dy] = [x - lens.x, y - lens.y];
        const distance = Math.hypot(dx, dy);
        if (lens.strength < 0.02 || distance >= lens.radius || distance < 1) return { x, y, glow: 0 };
        const depth = 1 - distance / lens.radius;
        const push = Math.sin(depth * Math.PI) * 10 * lens.strength;
        return { x: x + (dx / distance) * push, y: y + (dy / distance) * push, glow: smoothstep(depth) * lens.strength };
    };
    const paint = (step: number, alpha: number, stamp: (x: number, y: number) => void, skip: (ix: number, iy: number) => boolean) => {
        if (alpha < 0.012) return;
        const [fromX, fromY] = [Math.floor(-origin.x / step), Math.floor(-origin.y / step)];
        for (let ix = fromX; origin.x + ix * step < width + step; ix++) {
            for (let iy = fromY; origin.y + iy * step < height + step; iy++) {
                if (skip(ix, iy)) continue;
                const spot = bend(origin.x + ix * step, origin.y + iy * step);
                context.fillStyle = spot.glow > 0.1 ? palette.accent : palette.grid;
                context.globalAlpha = alpha + spot.glow * 0.28;
                stamp(Math.round(spot.x), Math.round(spot.y));
            }
        }
    };
    paint(minor, 0.13 * fade, (x, y) => context.fillRect(x, y, 1, 1), (ix, iy) => ix % GRID_RATIO === 0 && iy % GRID_RATIO === 0);
    paint(
        major,
        0.14 + 0.09 * fade,
        (x, y) => {
            context.fillRect(x - 2, y, 5, 1);
            context.fillRect(x, y - 2, 1, 5);
        },
        () => false,
    );
    context.globalAlpha = 1;
}

function text(context: CanvasRenderingContext2D, value: string, x: number, y: number, color: string, alpha: number, align: CanvasTextAlign = 'left'): void {
    context.globalAlpha = alpha;
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
}

/** Guides of the arrangement: rings and rays, columns. */
export function drawGuides(context: CanvasRenderingContext2D, view: View, arrangement: Arrangement, palette: Palette): void {
    const { z } = view.camera;
    context.lineWidth = 1;
    context.font = '10px "IBM Plex Mono", Menlo, Consolas, monospace';
    context.strokeStyle = palette.grid;
    const center = toScreen(view, view.width / 2, view.height / 2);
    const outer = arrangement.rings.at(-1);
    if (outer) {
        context.globalAlpha = 0.08;
        for (let ray = 0; ray < 12; ray++) {
            const angle = (ray / 12) * Math.PI * 2;
            context.beginPath();
            context.moveTo(center.x, center.y);
            context.lineTo(center.x + Math.cos(angle) * outer.rx * 1.04 * z, center.y + Math.sin(angle) * outer.ry * 1.04 * z);
            context.stroke();
        }
    }
    for (const ring of arrangement.rings) {
        context.globalAlpha = 0.22;
        context.beginPath();
        context.ellipse(center.x, center.y, ring.rx * z, ring.ry * z, 0, 0, Math.PI * 2);
        context.stroke();
    }
    context.globalAlpha = 0.14;
    for (const column of arrangement.columns) {
        const top = toScreen(view, column, view.height * 0.03);
        const bottom = toScreen(view, column, view.height * 0.97);
        context.beginPath();
        context.moveTo(top.x, top.y);
        context.lineTo(bottom.x, bottom.y);
        context.stroke();
    }
    context.globalAlpha = 1;
}

export interface TableRow {
    rect: Rect;
    row: number;
    score: number;
    label: string;
    tone: 'active' | 'linked' | 'quiet';
    isAlert: boolean;
}

/** The side bars of the table: rank, bar and value on the left, the bus for the connections on the right. */
export function drawTable(context: CanvasRenderingContext2D, view: View, frame: TableFrame, rows: TableRow[], bottom: number, palette: Palette): void {
    const spine = frame.left + frame.rail;
    const edge = frame.right + frame.rail;
    const end = Math.min(view.height, bottom);
    context.font = '10.5px "IBM Plex Mono", Menlo, Consolas, monospace';
    context.lineWidth = 1;
    context.fillStyle = palette.sunken;
    context.globalAlpha = 0.75;
    context.fillRect(frame.left, 0, frame.rail, end);
    context.fillRect(frame.right, 0, frame.rail, end);
    const barRight = spine - 92;
    const barWidth = Math.max(0, barRight - frame.left - 34);
    context.strokeStyle = palette.grid;
    for (let mark = 0; mark <= 4; mark++) {
        context.globalAlpha = mark % 2 ? 0.07 : 0.14;
        for (const x of [barRight - (mark / 4) * barWidth, frame.right + (mark / 4) * frame.rail]) {
            context.beginPath();
            context.moveTo(Math.round(x) + 0.5, TABLE_HEAD);
            context.lineTo(Math.round(x) + 0.5, end);
            context.stroke();
        }
    }
    context.globalAlpha = 0.3;
    for (const x of [spine, frame.right]) {
        context.beginPath();
        context.moveTo(x + 0.5, 0);
        context.lineTo(x + 0.5, end);
        context.stroke();
    }
    for (const { rect, row, score, label, tone, isAlert } of rows) {
        const y = Math.round(rect.y + rect.h / 2);
        const isLit = tone !== 'quiet';
        const color = isAlert ? palette.alert : isLit ? palette.accent : palette.grid;
        if (rect.h > ROW + 4) {
            context.globalAlpha = 0.85;
            context.fillStyle = color;
            context.fillRect(spine - 2, rect.y + 1, 3, rect.h - 2);
        }
        context.globalAlpha = isLit ? 0.95 : 0.4;
        context.fillStyle = color;
        const height = tone === 'active' ? 4 : 2;
        const bar = Math.max(3, score * barWidth);
        context.fillRect(barRight - bar, y - height / 2, bar, height);
        text(context, String(row + 1).padStart(2, '0'), frame.left + 6, y + 4, isLit ? color : palette.muted, isLit ? 1 : 0.8);
        text(context, label, spine - 8, y + 4, isLit ? color : palette.muted, isLit ? 1 : 0.85, 'right');
        context.globalAlpha = isLit ? 0.5 : 0.16;
        context.strokeStyle = color;
        context.beginPath();
        context.moveTo(spine, y + 0.5);
        context.lineTo(rect.x, y + 0.5);
        context.moveTo(rect.x + rect.w, y + 0.5);
        context.lineTo(frame.right, y + 0.5);
        context.stroke();
        context.globalAlpha = isLit ? 0.95 : 0.35;
        context.fillStyle = color;
        context.fillRect(frame.right + 4, y - 1, tone === 'active' ? 8 : 4, 3);
    }
    context.globalAlpha = 1;
    context.fillStyle = palette.sunken;
    context.fillRect(frame.left, 0, edge - frame.left, TABLE_HEAD);
    context.globalAlpha = 0.3;
    context.strokeStyle = palette.grid;
    context.strokeRect(frame.left + 0.5, 0.5, edge - frame.left, TABLE_HEAD);
    text(context, t.map.rankBy(frame.sortName), frame.left + 8, 21, palette.accent, 0.9);
    text(context, t.map.connected, frame.right + 8, 21, palette.accent, 0.9);
    context.textAlign = 'left';
    context.globalAlpha = 1;
}

function bow({ from, to, side }: Wire, bus: number | undefined, height: number): { x: number; y: number } {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.max(1, Math.hypot(dx, dy));
    if (bus !== undefined) return { x: from.x + bus * (0.28 + 0.68 * Math.min(1, Math.abs(dy) / Math.max(120, height * 0.82))) * 1.7, y: (from.y + to.y) / 2 };
    const bend = Math.min(46, length * 0.13) * side;
    return { x: (from.x + to.x) / 2 - (dy / length) * bend, y: (from.y + to.y) / 2 + (dx / length) * bend };
}

export function pointOn(wire: Wire, along: number, bus?: number, height = 0): { x: number; y: number } {
    const middle = bow(wire, bus, height);
    const rest = 1 - along;
    return { x: rest * rest * wire.from.x + 2 * rest * along * middle.x + along * along * wire.to.x, y: rest * rest * wire.from.y + 2 * rest * along * middle.y + along * along * wire.to.y };
}

function trace(context: CanvasRenderingContext2D, wire: Wire, until: number, bus: number | undefined, height: number): void {
    context.beginPath();
    context.moveTo(wire.from.x, wire.from.y);
    if (until >= 1) {
        const middle = bow(wire, bus, height);
        context.quadraticCurveTo(middle.x, middle.y, wire.to.x, wire.to.y);
    } else {
        for (let step = 1; step <= 24; step++) {
            const spot = pointOn(wire, (step / 24) * until, bus, height);
            context.lineTo(spot.x, spot.y);
        }
    }
    context.stroke();
}

interface Pulse {
    /** 0 to 1, how far the current has come after lighting up. */
    wave: number;
    time: number;
    strength: number;
    bus?: number;
    height: number;
}

/** Calm lines in the background, glowing ones with running pulses at the node in view. */
export function drawWires(context: CanvasRenderingContext2D, wires: Wire[], { wave, time, strength, bus, height }: Pulse, palette: Palette): void {
    context.lineCap = 'round';
    context.strokeStyle = palette.edge;
    context.lineWidth = 1;
    context.globalAlpha = 0.8;
    for (const wire of wires) if (wire.direction === 'none') trace(context, wire, 1, bus, height);
    wires.forEach((wire, index) => {
        if (wire.direction === 'none' || strength < 0.02) return;
        const color = wire.isAlert ? palette.alert : wire.direction === 'out' ? palette.accent : palette.blue;
        // The current should always start at the node in view, even if the line leads towards it.
        const lit = wire.direction === 'out' ? wire : { ...wire, from: wire.to, to: wire.from, side: wire.side === 1 ? (-1 as const) : (1 as const) };
        context.strokeStyle = color;
        context.globalAlpha = 0.22 * strength;
        context.lineWidth = 5;
        trace(context, lit, wave, bus, height);
        context.globalAlpha = 0.95 * strength;
        context.lineWidth = 1.6;
        trace(context, lit, wave, bus, height);
        if (wave > 0.66) {
            const [tip, before] = [pointOn(wire, 0.68, bus, height), pointOn(wire, 0.66, bus, height)];
            context.save();
            context.translate(tip.x, tip.y);
            context.rotate(Math.atan2(tip.y - before.y, tip.x - before.x));
            context.beginPath();
            context.moveTo(-5, -3.5);
            context.lineTo(1.5, 0);
            context.lineTo(-5, 3.5);
            context.stroke();
            context.restore();
        }
        const sparks = wave < 0.99 ? [wave] : [0, 0.5].map((shift) => (time * 0.00045 + index * 0.17 + shift) % 1);
        for (const along of sparks) {
            const spot = pointOn(wave < 0.99 ? lit : wire, along, bus, height);
            context.fillStyle = color;
            context.globalAlpha = 0.3 * strength;
            context.beginPath();
            context.arc(spot.x, spot.y, 4.6, 0, Math.PI * 2);
            context.fill();
            context.fillStyle = '#fff';
            context.globalAlpha = strength;
            context.beginPath();
            context.arc(spot.x, spot.y, 2, 0, Math.PI * 2);
            context.fill();
        }
    });
    context.globalAlpha = 1;
}

function brackets(context: CanvasRenderingContext2D, { x, y, w, h }: Rect, leg: number): void {
    context.beginPath();
    for (const [cornerX, cornerY, right, down] of [
        [x, y, 1, 1],
        [x + w, y, -1, 1],
        [x, y + h, 1, -1],
        [x + w, y + h, -1, -1],
    ] as const) {
        context.moveTo(cornerX, cornerY + leg * down);
        context.lineTo(cornerX, cornerY);
        context.lineTo(cornerX + leg * right, cornerY);
    }
    context.stroke();
}

/** The crosshair above the cards, one per color, plus the brackets around the card in view. */
export function drawReticle(context: CanvasRenderingContext2D, lens: Lens, target: Rect | undefined, focus: number, isAlert: boolean, hasRing: boolean, time: number, palette: Palette): void {
    const color = isAlert ? palette.alert : palette.accent;
    const { x, y, radius } = lens;
    context.strokeStyle = color;
    context.lineWidth = 1;
    if (hasRing && lens.strength > 0.02) {
        if (palette.theme === 'elite') {
            context.globalAlpha = 0.4 * lens.strength;
            for (const base of [0, Math.PI]) {
                context.beginPath();
                context.arc(x, y, radius, base - 0.76, base + 0.76);
                context.stroke();
                for (let mark = -3; mark <= 3; mark++) {
                    const angle = base + (mark * Math.PI) / 15;
                    const length = mark === 0 ? 9 : 4;
                    context.beginPath();
                    context.moveTo(x + Math.cos(angle) * (radius - length), y + Math.sin(angle) * (radius - length));
                    context.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
                    context.stroke();
                }
            }
        } else if (palette.theme === 'nasa') {
            context.globalAlpha = 0.42 * lens.strength;
            const half = radius * 0.85;
            brackets(context, { x: x - half, y: y - half, w: half * 2, h: half * 2 }, 20);
            context.beginPath();
            for (let mark = -4; mark <= 4; mark++) {
                context.moveTo(x + (mark / 4) * half * 0.68, y + half - (mark === 0 ? 7 : 3));
                context.lineTo(x + (mark / 4) * half * 0.68, y + half);
            }
            context.stroke();
        } else {
            context.globalAlpha = 0.3 * lens.strength;
            for (let quarter = 0; quarter < 4; quarter++) {
                context.beginPath();
                context.arc(x, y, radius, quarter * (Math.PI / 2) + 0.28, (quarter + 1) * (Math.PI / 2) - 0.28);
                context.stroke();
            }
            context.globalAlpha = 0.4 * lens.strength;
            context.beginPath();
            for (let mark = 0; mark < 24; mark++) {
                const angle = (mark * Math.PI) / 12;
                const inner = radius - (mark % 6 === 0 ? 6 : 2.5);
                context.moveTo(x + Math.cos(angle) * inner, y + Math.sin(angle) * inner);
                context.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
            }
            context.stroke();
            if (focus > 0.4) {
                for (const shift of [0, Math.PI]) {
                    const angle = ((time * 0.0004) % (Math.PI * 2)) + shift;
                    context.beginPath();
                    context.arc(x, y, radius * 0.94, angle, angle + 0.48);
                    context.stroke();
                }
            }
        }
        context.globalAlpha = 0.7 * lens.strength;
        context.fillStyle = color;
        context.fillRect(x - 4, y, 9, 1);
        context.fillRect(x, y - 4, 1, 9);
    }
    if (target && focus > 0.3) {
        context.globalAlpha = 0.9 * smoothstep((focus - 0.3) / 0.6);
        context.lineWidth = 1.25;
        brackets(context, { x: target.x - 5, y: target.y - 5, w: target.w + 10, h: target.h + 10 }, 9);
    }
    context.globalAlpha = 1;
}
