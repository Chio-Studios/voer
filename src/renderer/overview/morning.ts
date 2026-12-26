import { useEffect } from 'react';
import { getState, setState, useStore } from '../lib/store.ts';

const SHOWN = 'overview-day';
const OFF = 'overview-morning-off';

export const isMorningOn = () => localStorage.getItem(OFF) === null;
export const setMorning = (isOn: boolean) => (isOn ? localStorage.removeItem(OFF) : localStorage.setItem(OFF, '1'));

/** Shows the overview the first time in a day that someone is at the window. */
export function useMorning(isFree: boolean): void {
    const isReady = useStore((state) => state.data.ready) && isFree;
    useEffect(() => {
        if (!isReady) return;
        const look = () => {
            const today = new Date().toLocaleDateString('sv');
            if (!document.hasFocus() || !isMorningOn() || localStorage.getItem(SHOWN) === today || getState().overlay) return;
            localStorage.setItem(SHOWN, today);
            setState({ overlay: 'overview' });
        };
        look();
        addEventListener('focus', look);
        return () => removeEventListener('focus', look);
    }, [isReady]);
}
