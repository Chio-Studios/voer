import { system } from '../../shared/platform.ts';
import { hasMainKey } from '../lib/keys.ts';
import { useEffect } from 'react';
import { api } from '../lib/api.ts';
import { getState, useStore } from '../lib/store.ts';
import { retheme, setTerminalSize } from '../lib/terminal-registry.ts';
import { useBars } from './useBars.ts';
import { useThemeSet } from './useThemeSet.ts';

const STEP = 0.1;
/** The + and - keys are in different places depending on the keyboard, with ⌥ they deliver other characters. */
const LARGER = new Set(['BracketRight', 'Equal', 'NumpadAdd']);
const SMALLER = new Set(['Slash', 'Minus', 'NumpadSubtract']);

/** Color and text size, the same in every window. */
export function useAppearance(): void {
    const theme = useThemeSet();
    const terminalSize = useStore((state) => state.data.settings.terminalSize);
    useEffect(() => {
        document.documentElement.dataset.theme = theme;
        retheme(theme);
    }, [theme]);
    const fewColors = useStore((state) => state.data.settings.fewColors);
    useEffect(() => {
        document.documentElement.toggleAttribute('data-few-colors', fewColors);
    }, [fewColors]);
    useBars();
    useEffect(() => setTerminalSize(terminalSize), [terminalSize]);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            // On Windows Ctrl and Alt together are AltGr, which writes characters.
            if (!hasMainKey(event) || !(system() === 'windows' ? event.shiftKey && !event.altKey : event.altKey)) return;
            const change = LARGER.has(event.code) ? STEP : SMALLER.has(event.code) ? -STEP : 0;
            if (!change) return;
            event.preventDefault();
            event.stopPropagation();
            void api.request('saveSettings', { textScale: Math.round((getState().data.settings.textScale + change) * 100) / 100 });
        };
        addEventListener('keydown', onKey, true);
        return () => removeEventListener('keydown', onKey, true);
    }, []);
}
