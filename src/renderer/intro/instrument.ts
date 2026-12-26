import type { Palette } from '../map/draw.ts';
import { RINGS, SIZE, type Find } from './finds.ts';
import { BEATS, easeBothHard, easeOut, easeOutLong, smooth, within } from './timeline.ts';

const TURN = Math.PI * 2;
const TOP = -Math.PI / 2;
const INNER = 190;
const MONO = '"IBM Plex Mono", Menlo, monospace';
const THIN = '"SF Pro Display", "Helvetica Neue", Inter, sans-serif';

export interface Readout {
    name: string;
    amount: number;
    isAlert?: boolean;
}

export interface Look extends Palette {
    fg: string;
    fg2: string;
}

export interface Moment {
    at: number;
    /** Like `at`, but does not wait for the data: name, greeting and rings are finished by then. */
    opening: number;
    /** Keeps the rings turning. */
    clock: number;
    width: number;
    height: number;
    unit: number;
}

/** The instrument in the middle: rings, scales, beam, and what the beam finds. */
export class Instrument {
    private readonly context: CanvasRenderingContext2D;
    private readonly look: Look;

    constructor(context: CanvasRenderingContext2D, look: Look) {
        this.context = context;
        this.look = look;
    }

    private stroke(color: string, alpha: number, width: number, path: () => void): void {
        if (alpha <= 0.003) return;
        const { context } = this;
        context.globalAlpha = Math.min(1, alpha);
        context.strokeStyle = color;
        context.lineWidth = width;
        context.beginPath();
        path();
        context.stroke();
    }

    private ring(radius: number, width: number, alpha: number, from = 0, to = 1): void {
        if (to > from) this.stroke(this.look.accent, alpha, width, () => this.context.arc(0, 0, radius, from * TURN + TOP, to * TURN + TOP));
    }

    private scale(radius: number, marks: number, length: number, alpha: number, share: number, major: number, turn = 0): void {
        for (const isMajor of [false, true]) {
            this.stroke(this.look.accent, isMajor ? alpha : alpha * 0.5, 1, () => {
                for (let mark = 0; mark < marks * share; mark++) {
                    if ((mark % major === 0) !== isMajor) continue;
                    const angle = (mark / marks) * TURN + TOP + turn;
                    const end = radius + length * (isMajor ? 2.3 : 1);
                    this.context.moveTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
                    this.context.lineTo(Math.cos(angle) * end, Math.sin(angle) * end);
                }
            });
        }
    }

    private write(text: string, x: number, y: number, { size, alpha, color, align = 'left', font = MONO, weight = 400, space = 0 }: { size: number; alpha: number; color: string; align?: CanvasTextAlign; font?: string; weight?: number; space?: number }): void {
        if (alpha <= 0.003) return;
        const { context } = this;
        context.globalAlpha = Math.min(1, alpha);
        context.font = `${weight} ${size}px ${font}`;
        context.letterSpacing = `${space}px`;
        context.textAlign = align;
        context.fillStyle = color;
        context.fillText(text, x, y);
    }

    /** A line from edge to edge, the first thing there is. */
    horizon({ at, opening, width, height, unit }: Moment): void {
        const { context, look } = this;
        const half = (width / 2) * easeOutLong(within(opening, BEATS.horizon, 620));
        const gap = INNER * unit * easeOut(within(opening, 640, 1000));
        const alpha = 0.75 * (1 - within(opening, 900, 1700) * 0.72) * (1 - smooth(within(at, 3000, 3900)));
        if (half <= gap || alpha <= 0.003) return;
        const color = context.createLinearGradient(width / 2 - half, 0, width / 2 + half, 0);
        color.addColorStop(0, 'transparent');
        color.addColorStop(0.5, look.accent);
        color.addColorStop(1, 'transparent');
        context.globalAlpha = alpha;
        context.fillStyle = color;
        context.fillRect(width / 2 - half, height / 2, half - gap, 1);
        context.fillRect(width / 2 + gap, height / 2, half - gap, 1);
    }

    rings({ at, opening, clock, width, height, unit }: Moment): void {
        const { context, look } = this;
        const away = within(at, 3000, 3900);
        const alpha = 1 - smooth(away);
        const grow = (from: number, to: number) => easeOut(within(opening, from, to));
        // Draws in a little before it bursts.
        const push = unit * (1 + 1.5 * easeBothHard(away) - 0.035 * smooth(within(at, BEATS.charge, 3050)) * (1 - away));
        context.save();
        context.translate(width / 2, height / 2);
        context.scale(push, push);
        this.ring(INNER, 1, 0.55 * alpha, 0, grow(560, 1150));
        this.ring(INNER, 3, 0.9 * alpha, Math.max(0, grow(560, 1250) - 0.09 * (1 - within(opening, 1100, 1350))), grow(560, 1250));
        this.scale(INNER + 8, 180, 4, 0.55 * alpha, grow(700, 1300), 15);
        const spin = clock * 0.000055 + 0.55 * (1 - grow(700, 2100));
        for (let part = 0; part < 3; part++) this.ring(232, 5, 0.2 * alpha * grow(800, 1200), part / 3 + spin, part / 3 + spin + 0.2 * grow(800, 1350));
        for (let part = 0; part < 2; part++) this.ring(241, 1, 0.65 * alpha * grow(900, 1300), part / 2 - spin * 1.7, part / 2 - spin * 1.7 + 0.31 * grow(900, 1350));
        RINGS.forEach((radius, index) => this.ring(radius, 1, 0.2 * alpha, 0, grow(850 + index * 90, 1350 + index * 90)));
        this.scale((RINGS[2] ?? 0) + 12, 72, 5, 0.42 * alpha, grow(1000, 1600), 6, -spin * 0.4);
        for (let mark = 0; mark < 12; mark++) {
            const angle = (mark / 12) * TURN + TOP;
            this.write(String(mark * 30).padStart(3, '0'), Math.cos(angle) * 442, Math.sin(angle) * 442 + 3, { size: 9, alpha: 0.6 * alpha * within(opening, 1100 + mark * 30, 1300 + mark * 30), color: look.muted, align: 'center' });
        }
        this.beam(at);
        const burst = within(at, BEATS.burst - 20, 3700);
        if (burst > 0 && burst < 1) for (const [delay, strength] of [[0, 0.8], [0.18, 0.35]] as const) {
            const share = Math.max(0, burst - delay) / (1 - delay);
            this.ring(INNER + 420 * easeOut(share), 1.4, strength * (1 - share));
        }
        context.restore();
    }

    private beam(at: number): void {
        const { context, look } = this;
        const alpha = Math.min(within(at, BEATS.sweep - 40, BEATS.sweep + 100), 1 - within(at, BEATS.sweepEnd - 50, 3000));
        if (alpha <= 0) return;
        const angle = within(at, BEATS.sweep, BEATS.sweepEnd) * TURN + TOP;
        const outer = (RINGS[2] ?? 0) + 8;
        const cone = context.createConicGradient(angle - TURN * 0.17, 0, 0);
        cone.addColorStop(0, 'transparent');
        cone.addColorStop(0.169, look.accent);
        cone.addColorStop(0.1701, 'transparent');
        cone.addColorStop(1, 'transparent');
        context.globalAlpha = 0.27 * alpha;
        context.fillStyle = cone;
        context.beginPath();
        context.arc(0, 0, outer, 0, TURN);
        context.arc(0, 0, INNER, 0, TURN, true);
        context.fill('evenodd');
        this.stroke(look.accent, 0.95 * alpha, 1.2, () => {
            context.moveTo(Math.cos(angle) * INNER, Math.sin(angle) * INNER);
            context.lineTo(Math.cos(angle) * (outer + 4), Math.sin(angle) * (outer + 4));
        });
    }

    /** A point with its name, until its card has grown out of it. */
    find(find: Find, at: number, spot: { x: number; y: number; share: number }, unit: number): void {
        const isLit = within(at, find.litAt, find.litAt + 120);
        const rest = (1 - within(spot.share, 0.14, 0.32)) * (find.isQuiet ? 0.45 : 1);
        if (isLit <= 0 || rest <= 0) return;
        const { context, look } = this;
        const color = find.isWaiting ? look.alert : look.accent;
        const { x, y } = spot;
        const flash = 1 - within(at, find.litAt, find.litAt + 620);
        this.stroke(color, flash * rest, 1, () => context.arc(x, y, (6 + (find.isQuiet ? 12 : 30) * (1 - flash)) * unit, 0, TURN));
        context.fillStyle = color;
        if (!find.isQuiet) {
            context.globalAlpha = 0.22 * rest;
            context.beginPath();
            context.arc(x, y, 9 * unit, 0, TURN);
            context.fill();
        }
        const size = (find.isQuiet ? 3.4 : 5.4) * isLit * unit;
        context.globalAlpha = rest;
        context.save();
        context.translate(x, y);
        context.rotate(Math.PI / 4);
        context.fillRect(-size / 2, -size / 2, size, size);
        context.restore();
        const { tag } = find;
        const shown = Math.min(within(at, find.litAt + 60, find.litAt + 300), 1 - within(spot.share, 0, 0.12));
        if (!tag || shown <= 0) return;
        const { side, up, reach, text } = tag;
        this.stroke(color, 0.6 * shown, 1, () => {
            context.moveTo(x + 6 * side * unit, y + 6 * up * unit);
            context.lineTo(x + (6 + reach * shown) * side * unit, y + (6 + reach * shown) * up * unit);
            context.lineTo(x + (6 + reach + 18 * shown) * side * unit, y + (6 + reach) * up * unit);
        });
        this.write(text.slice(0, Math.ceil(text.length * shown)), x + (29 + reach) * side * unit, y + ((6 + reach) * up + 3.5) * unit, { size: 10 * unit, alpha: 0.95 * shown, color: find.isWaiting ? look.alert : look.fg2, align: side < 0 ? 'right' : 'left' });
    }

    /** Numbers in the four corners, they count along with the beam. */
    readouts([first, second, third, fourth]: Readout[], { at, opening, width, height, unit }: Moment): void {
        const alpha = within(opening, 1150, 1500) * (1 - within(at, 2950, 3200));
        const half = Math.min(width / 2 - 60 * unit, (SIZE.width / 2 - 96) * unit);
        const [left, right] = [width / 2 - half, width / 2 + half];
        const low = height / 2 + (SIZE.height / 2 - 92) * unit;
        const spots: [Readout | undefined, number, number, 'left' | 'right'][] = [[first, left, height / 2 - 26 * unit, 'left'], [second, right, height / 2 - 26 * unit, 'right'], [third, left, low, 'left'], [fourth, right, low, 'right']];
        for (const [readout, x, y, align] of spots) {
            if (!readout) continue;
            const color = readout.isAlert ? this.look.alert : undefined;
            this.write(String(readout.amount).padStart(2, '0'), x, y, { size: 62 * unit, alpha: 0.95 * alpha, color: color ?? this.look.fg, align, font: THIN, weight: 200 });
            this.write(readout.name.toUpperCase(), x + (align === 'left' ? 3 * unit : 0), y + 20 * unit, { size: 9.5 * unit, alpha: 0.85 * alpha, color: color ?? this.look.muted, align, space: 3 * unit });
            this.context.globalAlpha = 0.5 * alpha;
            this.context.fillStyle = color ?? this.look.accent;
            const length = 120 * unit * alpha;
            this.context.fillRect(align === 'left' ? x : x - length, y + 32 * unit, length, 1);
        }
        this.context.letterSpacing = '0px';
    }
}
