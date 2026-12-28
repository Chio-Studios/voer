import { hostOf } from '../widgets/hosts.ts';
import type { Bar, CardContent, MapNode } from './graph.ts';
import { Counters, EdgeLight, glideBar } from './effects.ts';
import { sendWave, Steps } from '../lib/sign-life.ts';
import { isState, SIGNS } from '../lib/sign-shapes.ts';
import type { SessionState } from '../../shared/types.ts';
import { morph, Pace, RESTLESS } from './morph.ts';
import { isStill } from './still.ts';
import { fitClaims, keepWholeLines } from './whole-lines.ts';
import { t } from '../../texts/index.ts';

const SVG = 'http://www.w3.org/2000/svg';
/** Glyphs based on “Continuous UI” (MIT), one per state and kind. */
type Glyph = CardContent['glyph'] | 'device' | NonNullable<CardContent['rows']>[number]['icon'];
const GLYPHS: Record<Exclude<Glyph, SessionState>, string> = {
    device: 'M1.2 2h9.6v6.2H1.2ZM4 10.5h4M6 8.2v2.3',
    session: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9',
    project: 'M2.6 4.4a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2M9.4 4.4a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2M4.2 6H7.8',
    folder: 'M1.5 3H5L6 4.2H10.5V9.6H1.5Z',
    issue: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M6 5.4a.6 .6 0 1 0 0 1.2a.6 .6 0 1 0 0-1.2',
    pull: 'M3 1.6a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4M3 4v4M3 8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4M9 8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4M9 8V4.6L6.4 2.6',
    tool: 'M1.5 2h9v8h-9ZM1.5 4.6h9',
    note: 'M2.5 1.5H7.5L9.5 3.5V10.5H2.5ZM4.3 5.5H7.7M4.3 7.7H7.7',
    branch: 'M3 1.5v9M3 7.5c4 0 6-1 6-4M9 1.6a1 1 0 1 0 0 2a1 1 0 1 0 0-2',
    live: 'M6 10V2M2.8 5.2 6 2l3.2 3.2',
};

function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
    const element = document.createElement(tag);
    element.className = className;
    element.append(...children);
    return element;
}

function drawing(d: string): SVGElement {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('class', 'glyph');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
}

const glyph = (name: Glyph): Element => (isState(name) ? el('i', `sign ${name}`, drawing(SIGNS[name])) : drawing(GLYPHS[name]));

function track(share: number, delay: number): HTMLElement {
    const fill = el('i', '');
    fill.style.transform = `scaleX(${Math.round(share * 100) / 100})`;
    fill.style.animationDelay = `${delay}ms`;
    return el('span', 'track', fill);
}

function tinted(element: HTMLElement, color: string): HTMLElement {
    element.style.setProperty('--tint', color);
    return element;
}

const mixColor = (index: number) => `var(--mix-${index + 1})`;
const MICRO_DAYS = 14;
/** Narrower than this a widget only shows title and value, see widget-extras.css. */
const LEAST_WIDGET = 240;

/** Tiny picture for narrow rows. */
function micro({ bars, chart }: CardContent): HTMLElement {
    const shown = chart === 'days' ? bars.slice(-MICRO_DAYS) : bars;
    return el(
        'span',
        `micro ${chart}`,
        ...shown.map((bar, index) => {
            const column = el('i', bar.share > 0 ? 'on' : '');
            column.style.height = `${Math.max(2, Math.round(bar.share * 11))}px`;
            return chart === 'mix' ? tinted(column, mixColor(index)) : column;
        }),
    );
}

/** One bar of all kinds, below it name and number per kind. */
function mixChart(bars: Bar[]): HTMLElement {
    const parts = bars.map((bar, index) => ({ bar, index, amount: Number(bar.text) })).filter(({ amount }) => amount > 0);
    const segments = parts.map(({ bar, index, amount }) => {
        const segment = tinted(el('i', ''), mixColor(index));
        segment.dataset.key = bar.short;
        segment.style.flexGrow = String(amount);
        segment.title = `${bar.name}: ${bar.text}`;
        return segment;
    });
    const names = parts.map(({ bar, index }) => tinted(el('span', '', el('i', ''), bar.short, el('b', '', bar.text)), mixColor(index)));
    return el('div', 'mix-chart', el('div', 'share-bar', ...segments), el('div', 'mix-names', ...names));
}

function daysChart(bars: Bar[]): HTMLElement {
    const columns = bars.map((bar) => {
        const fill = el('i', '');
        fill.style.height = `${Math.round(bar.share * 100)}%`;
        const column = el('span', '', fill);
        column.title = `${bar.name}: ${bar.text}`;
        return column;
    });
    return el('div', 'days-chart', ...columns);
}

function chipRow(chips: CardContent['chips']): HTMLElement {
    return el('div', 'card-chips', ...chips.map(({ name, color }) => tinted(el('span', 'gh-tag', name), color)));
}

/** The click on it arrives in `MapView`. */
function resumeButton(): HTMLElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card-resume';
    button.textContent = t.map.carryOn;
    button.title = t.map.opensTheProjectTheWay;
    return button;
}

const dotRow = (colors: string[]) => el('span', 'card-dots', ...colors.map((color) => tinted(el('i', ''), color)));

const cardRows = (rows: NonNullable<CardContent['rows']>) => el('div', 'card-rows lod3', ...rows.map(({ icon, text, amount }) => el('div', '', glyph(icon), el('span', '', text), el('b', '', amount))));

function contextMeter(share: number): HTMLElement {
    const percent = Math.round(share * 100);
    const number = el('b', '', `${percent} %`);
    number.dataset.count = String(percent);
    const row = el('div', 'context lod1', el('span', '', t.map.context), track(share, 0), number);
    if (share >= 0.8) row.classList.add('tight');
    return row;
}

const RADAR = { size: 120, center: 60, radius: 41 };

function radar(bars: Bar[]): SVGElement {
    const point = (index: number, share: number) => {
        const angle = -Math.PI / 2 + (index * Math.PI * 2) / bars.length;
        return `${(RADAR.center + Math.cos(angle) * RADAR.radius * share).toFixed(1)},${(RADAR.center + Math.sin(angle) * RADAR.radius * share).toFixed(1)}`;
    };
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${RADAR.size} ${RADAR.size}`);
    svg.setAttribute('class', 'radar');
    for (const [className, shares] of [
        ['web', bars.map(() => 0.33)],
        ['web', bars.map(() => 0.66)],
        ['web', bars.map(() => 1)],
        ['shape', bars.map((bar) => Math.max(0.04, bar.share))],
    ] as const) {
        const shape = document.createElementNS(SVG, 'polygon');
        shape.setAttribute('class', className);
        shape.setAttribute('points', shares.map((share, index) => point(index, share)).join(' '));
        svg.append(shape);
    }
    bars.forEach((bar, index) => {
        const label = document.createElementNS(SVG, 'text');
        const [x = '0', y = '0'] = point(index, 1.24).split(',');
        label.setAttribute('x', x);
        label.setAttribute('y', String(Number(y) + 3));
        label.textContent = bar.short;
        svg.append(label);
    });
    return svg;
}

const deviceSign = ({ device }: CardContent) => (device ? [el('span', 'device-sign', glyph('device'), el('span', '', device))] : []);

/** Only the calm list shows it. */
function initial({ glyph: kind, title }: CardContent): HTMLElement[] {
    if (kind !== 'project') return [];
    const letter = el('i', 'initial', [...title][0]?.toUpperCase() ?? '');
    letter.ariaHidden = 'true';
    return [letter];
}

const teamNote = ({ team = [] }: CardContent) => team.slice(0, 1).map(({ color }) => tinted(el('span', 'team-note', team.map(({ name }) => name).join(', ')), color));

function body(content: CardContent): HTMLElement {
    const { bars, chart, chips } = content;
    const isMix = chart === 'mix' && bars.length > 0;
    const top = Math.max(0, ...bars.map((bar) => bar.share));
    const hasData = bars.some((bar) => bar.share > 0);
    return el(
        'div',
        'body',
        ...initial(content),
        el('div', 'head', glyph(content.glyph), el('span', 'eyebrow', content.eyebrow), ...teamNote(content), ...deviceSign(content), el('span', 'tag', content.tag), ...(content.dots?.length ? [dotRow(content.dots)] : [])),
        el('div', 'title', content.title),
        el('div', `meta lod1${content.isProject ? ' of-project' : ''}`, content.meta),
        ...(chips.length ? [chipRow(chips)] : []),
        ...(content.canResume ? [resumeButton()] : []),
        el('div', 'claim lod1', content.claim),
        ...(content.context === undefined ? [] : [contextMeter(content.context)]),
        ...(content.rows?.length ? [cardRows(content.rows)] : []),
        ...(hasData ? [el('div', `mix lod2 ${chart}`, el('div', 'caption', content.barsTitle), isMix ? mixChart(bars) : daysChart(bars))] : []),
        ...(isMix && hasData ? [el('div', 'wide lod4', radar(bars), el('div', 'rows5', ...bars.map((bar, index) => tinted(el('div', bar.share === top ? 'top' : '', el('span', '', bar.name), track(bar.share, index * 26), el('b', '', bar.text)), mixColor(index)))))] : []),
        el('div', 'factors lod3', ...content.factors.map((factor, index) => el('div', '', el('span', '', factor.name), track(factor.share, 15 + index * 32), el('b', '', factor.text)))),
        el('div', 'foot lod3', content.foot),
    );
}

function line(content: CardContent): HTMLElement {
    return el('div', 'line-view', ...initial(content), glyph(content.glyph), el('span', 'line-name', el('span', 'line-title', content.title), ...teamNote(content), ...deviceSign(content)), el('span', 'line-pill', content.eyebrow), el('span', 'line-claim', content.claim.replace(/\s+/g, ' ')), el('span', `line-meta${content.isProject ? ' of-project' : ''}`, content.meta), el('span', 'line-tag', content.tag), ...(content.bars.length ? [micro(content)] : []));
}

const FADE = 220;
/** So long a new card only comes to rest: what is read in at the start is no change. */
const FRESH = 3000;
const LIFTED = 0.045;
const counters = new Counters();

export interface CardState {
    attention: number;
    isPrimary: boolean;
    isNeighbor: boolean;
    isOpenFolder: boolean;
    isQuiet: boolean;
    /** 0 to 1, how far it is lifted above the others. */
    lift: number;
}

/** A card in the DOM. Its size alone decides how much it shows (container queries in map.css). */
export class Card {
    readonly element = document.createElement('article');
    private content = '';
    private look = '';
    private box = '';
    private kind = '';
    private shown = '';
    private readonly pace = new Pace();
    private shift: ReturnType<typeof setTimeout> | undefined;
    private need: number | undefined;
    private state: MapNode['state'];
    private readonly light = new EdgeLight();
    private readonly steps = new Steps(() => this.wave());
    private shade: HTMLElement | undefined;
    /** When the bar of tools changed last. */
    private barAt = -Infinity;
    private stopFitting: (() => void) | undefined;

    constructor(node: MapNode) {
        this.element.tabIndex = 0;
        this.element.dataset.id = node.id;
        this.element.toggleAttribute('data-fresh', true);
        setTimeout(() => this.element.removeAttribute('data-fresh'), FRESH);
        this.update(node);
    }

    update(node: MapNode): void {
        this.need = node.need;
        const hasOtherState = node.state !== this.state;
        this.state = node.state;
        this.kind = `card ${node.kind} ${node.state ?? ''} ${node.alert ?? ''} ${node.remote ? 'remote' : ''} ${node.remote === 'away' ? 'away' : ''} ${node.isGood ? 'good' : ''}`;
        this.element.toggleAttribute('data-mark', node.color !== undefined);
        this.element.style.setProperty('--mark', node.color ?? '');
        const key = JSON.stringify(node.content);
        if (key !== this.content) this.show(node, key);
        if (node.kind !== 'session') return;
        if (hasOtherState && !this.isFresh && !this.element.hidden && !isStill()) {
            this.wave();
            this.light.run(this.element);
        }
        if (node.state === 'busy') this.steps.see(node.metrics.tools);
        else this.steps.stop();
    }

    private wave(): void {
        for (const sign of this.element.querySelectorAll(':scope > .body > .head > .sign, :scope > .line-view > .sign')) sendWave(sign);
    }

    get isFresh(): boolean {
        return this.element.hasAttribute('data-fresh');
    }

    remove(): void {
        this.stopFitting?.();
        this.steps.stop();
        this.dropShade();
        this.element.remove();
    }

    dropShade(): void {
        if (!this.shade) return;
        this.shade.remove();
        this.shade = undefined;
        this.element.style.willChange = '';
    }

    private show(node: MapNode, key: string): void {
        this.content = key;
        this.element.setAttribute('aria-label', [node.content.title, node.content.device].filter(Boolean).join(', '));
        if (this.element.firstChild) {
            if (node.kind !== 'tool') this.renew(node.content);
            return;
        }
        if (node.kind === 'tool') return this.element.append(el('i', 'glow'), hostOf(node.id));
        const inside = body(node.content);
        this.element.append(el('i', 'glow'), line(node.content), inside);
        this.stopFitting = keepWholeLines(inside);
    }

    /** Only what is different moves, everything else stays as it is. */
    private renew(content: CardContent): void {
        const isAtOnce = this.element.hidden !== false || this.isFresh || isStill();
        const glide = isAtOnce ? undefined : glideBar(this.element);
        const { changed, counted, added } = morph(this.element, [el('i', 'glow'), line(content), body(content)]);
        if (this.element.hidden === false) fitClaims(this.element.querySelectorAll(':scope > .body'));
        for (const part of counted) if (part instanceof HTMLElement) counters.run(part, isAtOnce);
        if (isAtOnce) return;
        const parts = new Set([...changed, ...added]);
        const restless = this.pace.restless(parts, performance.now());
        // With every step it would glide without end.
        const now = performance.now();
        if (glide?.(now - this.barAt > RESTLESS)) this.barAt = now;
        for (const part of parts) if (!restless.has(part) && part.checkVisibility()) part.animate({ opacity: [0.2, 1] }, { duration: FADE, easing: 'ease-out' });
    }

    /** The colors of a state go over into those of the next one. Everywhere else, such as under the mouse, they are there at once. */
    private changeState(): void {
        if (this.shown !== '' && this.shown !== this.kind) {
            this.element.toggleAttribute('data-shift', true);
            clearTimeout(this.shift);
            this.shift = setTimeout(() => this.element.removeAttribute('data-shift'), FADE * 2);
        }
        this.shown = this.kind;
    }

    place(x: number, y: number, w: number, h: number, state: CardState): void {
        const { style } = this.element;
        const spot = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${state.lift > 0 ? ` scale(${(1 + LIFTED * state.lift).toFixed(4)})` : ''}`;
        style.transform = spot;
        this.castShade(spot, w, h, state.lift);
        const box = `${w.toFixed(1)}:${h.toFixed(1)}`;
        if (box !== this.box) {
            this.box = box;
            style.width = `${w.toFixed(1)}px`;
            style.height = `${h.toFixed(1)}px`;
            // Flat but complete, a widget should not collapse into one line.
            if (this.need !== undefined) this.element.querySelector('.widget-host')?.toggleAttribute('data-fits', h >= this.need - 4 && w >= LEAST_WIDGET);
        }
        const depth = state.isPrimary ? 60 : (state.lift > 0 ? 45 : 0) + Math.round(state.attention * 40) + (state.isNeighbor ? 5 : 0);
        const look = `${this.kind}${state.isPrimary ? ' primary' : ''}${state.isNeighbor ? ' neighbor' : ''}${state.isOpenFolder ? ' open' : ''}${state.isQuiet ? ' quiet' : ''}|${depth}`;
        if (look === this.look) return;
        this.look = look;
        this.changeState();
        this.element.className = look.split('|')[0] ?? '';
        style.zIndex = String(state.isOpenFolder ? 0 : depth + 1);
    }

    /** The shadow is an element of its own, so that it only has to fade and not to be drawn anew. */
    private castShade(spot: string, w: number, h: number, lift: number): void {
        const { style } = this.element;
        if (lift <= 0) return this.dropShade();
        if (!this.shade) {
            this.shade = el('i', 'card-shade');
            style.willChange = 'transform';
            this.element.before(this.shade);
        }
        this.shade.style.cssText = `width: ${w.toFixed(1)}px; height: ${h.toFixed(1)}px; transform: ${spot}; opacity: ${lift.toFixed(3)}`;
    }
}
