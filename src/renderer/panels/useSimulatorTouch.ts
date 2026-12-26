import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject, type WheelEvent } from 'react';
import { SIMULATOR_KEYS, type ScreenSize, type SimulatorInput, type SimulatorKey } from '../../shared/simulator.ts';
import { api, errorText } from '../lib/api.ts';
import { notice } from '../lib/store.ts';

const SLOP = 6;
const HOLD = 450;
const WHEEL_REST = 70;
const TYPING_REST = 40;
const EDGE = 12;

interface Finger {
    x: number;
    y: number;
    isDown: boolean;
    hold: ReturnType<typeof setTimeout>;
}

const isKey = (key: string): key is SimulatorKey => key in SIMULATOR_KEYS;

/** Turns mouse, mouse wheel and keyboard into the input of a finger. */
export function useSimulatorTouch(udid: string, screen: RefObject<HTMLCanvasElement | null>, size: ScreenSize | undefined) {
    const finger = useRef<Finger>(undefined);
    const wheel = useRef<{ x: number; y: number; dx: number; dy: number; timer?: ReturnType<typeof setTimeout> }>(undefined);
    const typed = useRef<{ text: string; timer?: ReturnType<typeof setTimeout> }>({ text: '' });
    const send = (input: SimulatorInput) => api.request('simulatorInput', udid, input).catch((reason) => notice(errorText(reason)));
    const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
        const rect = screen.current?.getBoundingClientRect();
        if (!rect || !size) return undefined;
        const inside = (value: number, most: number) => Math.min(most - 1, Math.max(0, value));
        return { x: inside(((clientX - rect.x) / rect.width) * size.width, size.width), y: inside(((clientY - rect.y) / rect.height) * size.height, size.height) };
    };
    const flush = () => {
        clearTimeout(typed.current.timer);
        const { text } = typed.current;
        typed.current = { text: '' };
        if (text) send({ kind: 'text', text });
    };
    useEffect(
        () => () => {
            clearTimeout(finger.current?.hold);
            clearTimeout(wheel.current?.timer);
            clearTimeout(typed.current.timer);
        },
        [udid],
    );

    return {
        pointOf,
        type: (text: string) => void send({ kind: 'text', text }),
        press: send,
        onPointerDown: (event: PointerEvent<HTMLCanvasElement>) => {
            const point = pointOf(event);
            if (event.button !== 0 || !point) return;
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            const current: Finger = {
                ...point,
                isDown: false,
                hold: setTimeout(() => {
                    current.isDown = true;
                    send({ kind: 'down', x: current.x, y: current.y });
                }, HOLD),
            };
            finger.current = current;
        },
        onPointerMove: (event: PointerEvent) => {
            const { current } = finger;
            const point = current && pointOf(event);
            if (!current || !point) return;
            if (!current.isDown && Math.hypot(point.x - current.x, point.y - current.y) < SLOP) return;
            clearTimeout(current.hold);
            if (!current.isDown) send({ kind: 'down', x: current.x, y: current.y });
            current.isDown = true;
            send({ kind: 'move', ...point });
        },
        onPointerUp: (event: PointerEvent) => {
            const { current } = finger;
            finger.current = undefined;
            const point = current && pointOf(event);
            if (!current || !point) return;
            clearTimeout(current.hold);
            // A short click goes over as one whole tap, every app reliably recognizes that.
            send(current.isDown ? { kind: 'up', ...point } : { kind: 'tap', x: current.x, y: current.y });
        },
        onWheel: (event: WheelEvent) => {
            const point = pointOf(event);
            if (event.ctrlKey || event.metaKey || !point || !size) return;
            const turn = wheel.current ?? { ...point, dx: 0, dy: 0 };
            wheel.current = turn;
            turn.dx += event.deltaX;
            turn.dy += event.deltaY;
            clearTimeout(turn.timer);
            turn.timer = setTimeout(() => {
                wheel.current = undefined;
                const within = (value: number, most: number) => Math.min(most - EDGE, Math.max(EDGE, value));
                send({ kind: 'swipe', x: turn.x, y: turn.y, toX: within(turn.x - turn.dx, size.width), toY: within(turn.y - turn.dy, size.height) });
            }, WHEEL_REST);
        },
        onKeyDown: (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey) return;
            if (isKey(event.key)) {
                flush();
                send({ kind: 'key', key: event.key });
            } else if (event.key.length === 1) {
                clearTimeout(typed.current.timer);
                typed.current.text += event.key;
                typed.current.timer = setTimeout(flush, TYPING_REST);
            } else return;
            event.preventDefault();
            event.stopPropagation();
        },
    };
}
