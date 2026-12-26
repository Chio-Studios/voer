import { useEffect, useRef } from 'react';
import { sounds } from '../lib/sound.ts';
import { getState, setState, useStore } from '../lib/store.ts';
import { drawGrid, readPalette } from '../map/draw.ts';
import { getOptions } from '../map/options.ts';
import { findsOf, SIZE, stagedAt, type Find, type Staged } from './finds.ts';
import { Instrument, type Look, type Readout } from './instrument.ts';
import { DrawnName } from './name.ts';
import { Score } from './score.ts';
import { mapStage } from './stage.ts';
import { BEATS, easeOut, mix, smooth, within } from './timeline.ts';
import { mayLook, SETTLE } from './wait.ts';
import { t } from '../../texts/index.ts';

const HURRY = 6;
const REPLAY = 'play-intro';
const NO_LENS = { x: 0, y: 0, radius: 0, strength: 0 };

let hasPlayed = false;

/** Once per start. The main process adds `#still` to windows nobody sees. */
export const wantsIntro = () => !hasPlayed && getOptions().intro && location.hash !== '#still' && !matchMedia('(prefers-reduced-motion: reduce)').matches;

export const replayIntro = () => dispatchEvent(new Event(REPLAY));

export function onReplayIntro(play: () => void): () => void {
    const start = () => {
        setState({ view: null, beside: null, overlay: null });
        play();
    };
    addEventListener(REPLAY, start);
    return () => removeEventListener(REPLAY, start);
}

function greeting(name: string): string {
    const hour = new Date().getHours();
    const words = hour >= 5 && hour < 11 ? t.app.goodMorning : hour >= 11 && hour < 18 ? t.app.goodDay : t.app.goodEvening;
    return `${words}, ${name}`;
}

function readLook(): Look {
    const style = getComputedStyle(document.querySelector('.map') ?? document.documentElement);
    return { ...readPalette(), fg: style.getPropertyValue('--fg').trim(), fg2: style.getPropertyValue('--fg2').trim() };
}

/** The bars come in part by part; what appears in them meanwhile has to wait as well. */
function showBars(at: number, home: HTMLElement, arrived: number): void {
    const parts = document.querySelectorAll<HTMLElement>('.topbar > *');
    parts.forEach((part, index) => {
        const share = easeOut(within(at, 3700 + index * 70, 4300 + index * 70));
        if (part.contains(home)) {
            part.style.borderColor = share < 1 ? `color-mix(in srgb, var(--border) ${Math.round(share * 100)}%, transparent)` : '';
            part.style.backgroundColor = share < 1 ? `color-mix(in srgb, var(--surface) ${Math.round(share * 100)}%, transparent)` : '';
            for (const child of part.children) if (child instanceof HTMLElement) child.style.opacity = String(child === home ? arrived : share);
        } else {
            part.style.opacity = String(share);
            part.style.transform = share < 1 ? `translateY(${(-14 * (1 - share)).toFixed(2)}px)` : '';
        }
    });
}

function freeBars(): void {
    for (const part of document.querySelectorAll<HTMLElement>('.topbar > *, .topbar > * > *')) for (const name of ['opacity', 'transform', 'border-color', 'background-color']) part.style.removeProperty(name);
}

/** Two eyes open, a beam looks around once, and everything it finds unfolds into its card on the map. */
export function Intro({ onEnd }: { onEnd: () => void }) {
    const layer = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawing = useRef<SVGSVGElement>(null);
    // Only with the first snapshot is it known whether sound is wanted.
    const isKnown = useStore((state) => state.data.home !== '');
    const owner = useStore((state) => state.data.settings.ownerName);

    useEffect(() => {
        const home = document.querySelector<HTMLElement>('.topbar .home');
        const map = document.querySelector<HTMLElement>('.map');
        const [area, board, svg] = [layer.current, canvas.current, drawing.current];
        const context = board?.getContext('2d');
        if (!isKnown || !home || !map || !area || !board || !svg || !context) return;
        hasPlayed = true;
        const root = document.documentElement;
        root.toggleAttribute('data-intro', true);
        area.toggleAttribute('data-playing', true);

        const [width, height] = [innerWidth, innerHeight];
        const unit = Math.min(1.5, width / SIZE.width, height / SIZE.height);
        const center = { x: width / 2, y: height / 2 };
        board.width = width * devicePixelRatio;
        board.height = height * devicePixelRatio;
        area.style.setProperty('--unit', String(unit));
        const instrument = new Instrument(context, readLook());
        const name = new DrawnName(svg, getState().data.settings.appIcon);
        const palette = readPalette();
        const score = getState().data.settings.sound ? Score.start(sounds) : undefined;

        const begun = performance.now();
        let [at, opening, last, frame, speed] = [0, 0, begun, 0, 1];
        let [inFront, loadedAt] = [0, 0];
        let finds: Find[] | undefined;

        const lookAround = (): Find[] => {
            const found = findsOf(mapStage()?.cards() ?? [], center, unit);
            if (speed === 1) score?.sweep(found, at);
            return found;
        };

        const drawScene = (now: number): void => {
            const box = map.getBoundingClientRect();
            const homeBox = home.getBoundingClientRect();
            context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
            context.clearRect(0, 0, width, height);

            // The grid of the map itself takes over at the end, both lie exactly on top of each other then.
            const handOver = smooth(within(at, 4350, 5100));
            root.style.setProperty('--intro-map', handOver.toFixed(3));
            const uncovered = easeOut(within(opening, 450, 2300));
            if (handOver < 1) {
                context.save();
                context.beginPath();
                context.arc(center.x, center.y, (Math.hypot(width, height) / 2) * uncovered, 0, Math.PI * 2);
                context.clip();
                context.translate(box.left, box.top);
                drawGrid(context, { width: width - box.left, height: height - box.top, camera: { x: box.width / 2, y: box.height / 2, z: 1 } }, NO_LENS, palette);
                context.restore();
                if (handOver > 0) context.globalAlpha = 1;
            }
            area.style.setProperty('--light', ((0.5 * easeOut(within(opening, 200, 900)) + 0.5 * within(at, 2400, 3050)) * (1 - smooth(within(at, 3100, 4100)))).toFixed(3));
            area.style.setProperty('--greeting', (within(opening, 1450, 1850) * (1 - within(at, 2900, 3080))).toFixed(3));
            area.style.setProperty('--spacing', `${mix(0.7, 0.42, easeOut(within(opening, 1450, 2500))).toFixed(3)}em`);

            const moment = { at, opening, clock: now - begun, width, height, unit };
            instrument.horizon(moment);
            instrument.rings(moment);

            const cards = new Map((mapStage()?.cards() ?? []).map((card) => [card.id, card]));
            const places = new Map<string, Staged>();
            for (const find of finds ?? []) {
                const card = cards.get(find.id);
                if (!card) continue;
                const spot = stagedAt(find, card, at, center, unit);
                places.set(find.id, spot);
                instrument.find(find, at, { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2, share: spot.share }, unit);
            }
            // What came only after the beam has passed simply appears at the end.
            for (const card of cards.values()) if (!places.has(card.id)) places.set(card.id, { ...card.rect, opacity: card.isInView ? handOver : 0 });
            mapStage()?.place(places);

            const seen = (finds ?? []).filter((find) => find.litAt <= at && !find.isQuiet);
            const readouts: Readout[] = [
                { name: t.map.sessions2, amount: seen.filter((find) => find.kind === 'session').length },
                { name: t.map.projects, amount: seen.filter((find) => find.kind === 'project').length },
                { name: t.settings.issuesAndPrs, amount: seen.filter((find) => find.kind === 'task').length },
                { name: t.app.waitsForYou, amount: seen.filter((find) => find.isWaiting).length, isAlert: true },
            ];
            instrument.readouts(readouts, moment);
            const arrived = name.draw({ at, opening }, { center, home: { x: homeBox.left + homeBox.width / 2, y: homeBox.top + homeBox.height / 2 }, unit });
            showBars(at, home, arrived);
            root.style.setProperty('--intro-bar', smooth(within(at, 4100, 4600)).toFixed(3));
        };

        const step = (now: number) => {
            const passed = Math.min(50, now - last) * speed;
            if (document.hasFocus()) inFront += now - last;
            last = now;
            if (!loadedAt && mayLook(getState().data, { inFront, total: now - begun })) loadedAt = now;
            const canLook = finds !== undefined || speed > 1 || (loadedAt > 0 && now - loadedAt >= SETTLE);
            opening += passed;
            at = canLook ? at + passed : Math.min(at + passed, BEATS.wait);
            if (!finds && canLook && at >= BEATS.sweep) finds = lookAround();
            drawScene(now);
            if (at >= BEATS.end) onEnd();
            else frame = requestAnimationFrame(step);
        };
        const hurry = () => {
            if (speed > 1) return;
            speed = HURRY;
            score?.fade(0.4);
        };
        frame = requestAnimationFrame(step);
        addEventListener('keydown', hurry, true);
        area.addEventListener('pointerdown', hurry);
        return () => {
            cancelAnimationFrame(frame);
            removeEventListener('keydown', hurry, true);
            area.removeEventListener('pointerdown', hurry);
            root.removeAttribute('data-intro');
            for (const property of ['--intro-map', '--intro-bar']) root.style.removeProperty(property);
            area.removeAttribute('data-playing');
            freeBars();
            mapStage()?.place(undefined);
        };
    }, [isKnown, onEnd]);

    return (
        <div ref={layer} className="intro" aria-hidden="true">
            <canvas ref={canvas} />
            <svg ref={drawing} />
            {owner && <p>{greeting(owner)}</p>}
        </div>
    );
}
