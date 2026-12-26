import { useEffect } from 'react';
import { dayOf } from '../../shared/day.ts';
import { getState, setState, useStore } from '../lib/store.ts';

const SHOWN = 'day-review-shown';
const LOOK_EVERY = 30_000;

/** Has the configured time passed today without the review having opened? */
export function isReviewDue(at: string, shownOn: string | null, now: number): boolean {
    return at !== '' && shownOn !== dayOf(now) && new Date(now).toTimeString().slice(0, 5) >= at;
}

/** Shows the day review at the configured time, as soon as someone is at the window and has nothing else open. */
export function useEvening(): void {
    const at = useStore((state) => state.data.settings.dayReviewAt);
    useEffect(() => {
        if (!at) return;
        const look = () => {
            const { overlay, handover, menu } = getState();
            if (!document.hasFocus() || overlay || handover || menu || !isReviewDue(at, localStorage.getItem(SHOWN), Date.now())) return;
            localStorage.setItem(SHOWN, dayOf(Date.now()));
            setState({ overlay: 'day' });
        };
        const timer = setInterval(look, LOOK_EVERY);
        addEventListener('focus', look);
        return () => {
            clearInterval(timer);
            removeEventListener('focus', look);
        };
    }, [at]);
}
