import { useSyncExternalStore } from 'react';

const KEY = 'focus-timer';

export interface TimerState {
    phase: 'focus' | 'pause';
    /** When the phase ends; 0 as long as it stands still. */
    endsAt: number;
    /** What was left when pausing. */
    left: number;
    /** Rounds completed on this day. */
    rounds: number;
    day: string;
}

export interface TimerPlan {
    focus: number;
    pause: number;
}

const dayOf = (now: number) => new Date(now).toLocaleDateString('sv');
export const lengthOf = ({ focus, pause }: TimerPlan, phase: TimerState['phase']) => (phase === 'focus' ? focus : pause) * 60_000;
export const freshTimer = (plan: TimerPlan, now: number): TimerState => ({ phase: 'focus', endsAt: 0, left: lengthOf(plan, 'focus'), rounds: 0, day: dayOf(now) });

/** When the time is up, the other phase comes. The break starts by itself, work only on a click. */
export function advance(state: TimerState, plan: TimerPlan, now: number): TimerState {
    if (!state.endsAt || now < state.endsAt) return state;
    if (state.phase === 'pause') return { ...state, phase: 'focus', endsAt: 0, left: lengthOf(plan, 'focus') };
    const isSameDay = state.day === dayOf(now);
    return { phase: 'pause', endsAt: now + lengthOf(plan, 'pause'), left: 0, rounds: (isSameDay ? state.rounds : 0) + 1, day: dayOf(now) };
}

/** Is it work time right now? Paused, break and an expired round don't count. */
export const isFocusing = (state: TimerState | undefined, now: number) => state !== undefined && state.phase === 'focus' && state.endsAt > now;

export const remaining = (state: TimerState, now: number) => Math.max(0, state.endsAt ? state.endsAt - now : state.left);

function load(): TimerState | undefined {
    try {
        const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<TimerState> | null;
        if (!saved || (saved.phase !== 'focus' && saved.phase !== 'pause')) return undefined;
        return { phase: saved.phase, endsAt: Number(saved.endsAt) || 0, left: Number(saved.left) || 0, rounds: Number(saved.rounds) || 0, day: String(saved.day ?? '') };
    } catch {
        return undefined;
    }
}

let timer = load();
const listeners = new Set<() => void>();

export const getTimer = () => timer;
export function setTimer(next: TimerState): void {
    timer = next;
    localStorage.setItem(KEY, JSON.stringify(next));
    for (const listener of listeners) listener();
}
export const useTimer = () =>
    useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }, getTimer);
