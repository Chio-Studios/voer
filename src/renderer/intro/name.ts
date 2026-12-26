import type { AppIcon } from '../../shared/app-icons.ts';
import type { Moment } from './instrument.ts';
import { BEATS, easeBoth, easeBothHard, easeOut, mix, smooth, within } from './timeline.ts';

const SVG = 'http://www.w3.org/2000/svg';
/** Letters around the middle of the screen: height 86, from TOP on. */
const HEIGHT = 86;
const TOP = -HEIGHT / 2 + 8;
const LINE = 2.6;
/** The two dots above the O are the eyes of the icon. */
const DOTS = { x: 17, y: TOP - 19, size: 4.6 };
/** So that the drawn name is as tall as the one in the bar when it arrives. */
const SMALL = 0.125;

type Letter = 'v' | 'o' | 'r';

interface Sign {
    /** The letter this icon turns into. */
    becomes: Letter;
    eyes: { x: number; y: number; size: number };
    line: number;
    isAccent: boolean;
}

/** The icons of the app as they stand in the middle at first, see assets/icons. */
const SIGNS: Record<AppIcon, Sign> = {
    mask: { becomes: 'v', eyes: { x: 33, y: -64, size: 10 }, line: 8, isAccent: false },
    guardian: { becomes: 'o', eyes: { x: 33, y: 0, size: 13 }, line: 17, isAccent: false },
    beam: { becomes: 'o', eyes: { x: 25, y: 0, size: 11 }, line: 4, isAccent: true },
};
const BIG_RING: Record<AppIcon, number> = { mask: 0, guardian: 112, beam: 76 };

function shape(tag: string, attributes: Record<string, string | number>): SVGElement {
    const element = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
    return element;
}

const circle = (y: number, radius: number) => `M0 ${y - radius}a${radius} ${radius} 0 1 1 -.01 0`;
const arc = (radius: number, from: number, to: number) => {
    const at = (share: number) => `${(Math.sin(share * Math.PI * 2) * radius).toFixed(2)} ${(-Math.cos(share * Math.PI * 2) * radius).toFixed(2)}`;
    return `M${at(from)}A${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${at(to)}`;
};

/** A letter on its way from the icon to its place in the name; 1 is the letter. */
export function letterPath(letter: Letter, icon: AppIcon, share: number): string {
    const isSign = SIGNS[icon].becomes === letter;
    if (letter === 'r') return `M82 ${TOP + HEIGHT}V${TOP}H114a23 23 0 0 1 0 46H82M112 ${TOP + 46}L138 ${TOP + HEIGHT}`;
    if (letter === 'o') return circle(isSign ? mix(0, TOP + HEIGHT / 2, share) : TOP + HEIGHT / 2, isSign ? mix(BIG_RING[icon], HEIGHT / 2, share) : HEIGHT / 2);
    const way = isSign ? share : 1;
    const [left, middle, right] = [mix(-112, -140, way), mix(0, -104, way), mix(112, -68, way)];
    const [top, bottom] = [mix(-86, TOP, way), mix(102, TOP + HEIGHT, way)];
    return `M${left} ${top}L${middle} ${bottom}L${right} ${top}`;
}

/** The chosen icon opens its eyes, turns into the name and flies to its place in the bar. */
export class DrawnName {
    private readonly sign: Sign;
    private readonly icon: AppIcon;
    private readonly word = shape('g', {});
    private readonly lines: { path: SVGElement; letter: Letter }[] = [];
    private readonly eyes: { element: SVGElement; side: number; isGlow: boolean }[] = [];
    /** What belongs to the icon but not to a letter. */
    private readonly extras = shape('g', {});
    private readonly turning = shape('g', {});

    constructor(svg: SVGSVGElement, icon: AppIcon) {
        this.icon = icon;
        this.sign = SIGNS[icon];
        const blur = shape('filter', { id: 'intro-glow', x: '-60%', y: '-60%', width: '220%', height: '220%' });
        blur.append(shape('feGaussianBlur', { stdDeviation: 7 }));
        this.addExtras();
        this.word.append(this.extras);
        for (const isGlow of [true, false]) {
            const group = shape('g', isGlow ? { filter: 'url(#intro-glow)', opacity: 0.55, class: 'glow' } : {});
            for (const letter of ['v', 'o', 'r'] as const) {
                const path = shape('path', { pathLength: 1, 'stroke-dasharray': 1 });
                this.lines.push({ path, letter });
                group.append(path);
            }
            this.word.append(group);
        }
        for (const side of [-1, 1]) {
            for (const isGlow of [true, false]) {
                const element = shape('ellipse', isGlow ? { filter: 'url(#intro-glow)' } : {});
                this.eyes.push({ element, side, isGlow });
                this.word.append(element);
            }
        }
        svg.replaceChildren(blur, this.word);
    }

    private addExtras(): void {
        const { extras, turning, icon } = this;
        if (icon === 'mask') extras.append(shape('path', { d: 'M-76 -86L0 41L76 -86', class: 'thin' }));
        if (icon === 'guardian') {
            extras.append(shape('path', { d: circle(0, 132), class: 'thin' }));
            turning.append(shape('path', { d: arc(132, 0.105, 0.14), class: 'spark' }), shape('path', { d: arc(90, 0.06, 0.2), class: 'thin' }), shape('path', { d: arc(90, 0.56, 0.7), class: 'thin' }));
        }
        if (icon === 'beam') {
            extras.append(shape('path', { d: circle(0, 138), class: 'thin' }));
            turning.append(shape('path', { d: arc(107, 0.72, 0.99), class: 'broad' }), shape('path', { d: arc(107, 0.3, 0.52), class: 'broad' }), shape('path', { d: 'M0 -76V-138', class: 'ray' }), shape('path', { d: `${arc(107, 0.86, 1)}`, class: 'wake' }));
        }
        extras.append(turning);
    }

    /** `home` is the middle of the name in the bar. Returns how much of that one may already be seen. */
    draw({ at, opening }: Pick<Moment, 'at' | 'opening'>, { center, home, unit }: { center: { x: number; y: number }; home: { x: number; y: number }; unit: number }): number {
        const { sign, icon } = this;
        const change = easeBoth(within(opening, BEATS.change, BEATS.change + 480));
        const drawn = easeBothHard(within(opening, BEATS.sign, BEATS.sign + 480));

        const open = easeOut(within(opening, BEATS.eyes + 20, BEATS.eyes + 340));
        const lid = 1 - 0.92 * Math.sin(Math.PI * within(opening, BEATS.blink, BEATS.blink + 150));
        const charge = within(at, BEATS.charge, 3050) * (1 - within(at, 3000, 3900));
        // They leave a little earlier, otherwise the V of the mask would brush them.
        const lift = easeBoth(within(opening, BEATS.change - 110, BEATS.change + 270));
        const x = mix(sign.eyes.x, DOTS.x, lift);
        const y = mix(sign.eyes.y, DOTS.y, lift);
        const eye = mix(sign.eyes.size, DOTS.size, lift);
        for (const { element, side, isGlow } of this.eyes) {
            const size = eye * (isGlow ? 2.6 + 0.7 * lift : 1);
            element.setAttribute('cx', String(side * x));
            element.setAttribute('cy', String(y));
            element.setAttribute('ry', String(Math.max(0.35, size * open * lid)));
            element.setAttribute('rx', String(size * (0.4 + 0.6 * open) * (1 + 0.35 * charge)));
            element.style.opacity = String(within(opening, BEATS.eyes - 20, BEATS.eyes + 100) * (isGlow ? 0.42 + 0.4 * charge : 1));
        }

        for (const { path, letter } of this.lines) {
            const isSign = letter === sign.becomes;
            const start = BEATS.letters + (letter === 'r' ? 130 : 0);
            const share = isSign ? drawn : easeBothHard(within(opening, start, start + 480));
            path.setAttribute('d', letterPath(letter, icon, change));
            path.setAttribute('stroke-dashoffset', String(1 - share));
            path.style.strokeWidth = String(isSign ? mix(sign.line, LINE, change) : LINE);
            path.style.opacity = share > 0 ? '1' : '0';
            if (isSign && sign.isAccent) path.style.stroke = `color-mix(in srgb, var(--accent) ${Math.round((1 - change) * 100)}%, var(--fg))`;
        }
        this.extras.style.opacity = String(smooth(within(opening, BEATS.sign + 160, BEATS.sign + 480)) * (1 - smooth(within(opening, BEATS.change - 40, BEATS.change + 240))));
        this.extras.setAttribute('transform', `scale(${(1 + 0.35 * change).toFixed(3)})`);
        this.turning.setAttribute('transform', `rotate(${(mix(-200, 60, easeOut(within(opening, BEATS.sign, BEATS.change + 260))) * (icon === 'guardian' ? 0.35 : 1)).toFixed(1)})`);

        const flight = easeBothHard(within(at, BEATS.unfold - 10, BEATS.landed));
        const size = Math.exp(mix(Math.log(unit), Math.log(SMALL), flight));
        this.word.setAttribute('transform', `translate(${mix(center.x, home.x, flight).toFixed(2)} ${mix(center.y, home.y, flight).toFixed(2)}) scale(${size.toFixed(4)})`);
        const arrived = smooth(within(at, BEATS.landed - 250, BEATS.landed));
        this.word.style.opacity = String(1 - arrived);
        return arrived;
    }
}
