import { useSyncExternalStore } from 'react';
import { themeSet, type ThemeSet } from '../../shared/themes.ts';
import { useStore } from '../lib/store.ts';

const dark = matchMedia('(prefers-color-scheme: dark)');
const follow = (changed: () => void) => {
    dark.addEventListener('change', changed);
    return () => dark.removeEventListener('change', changed);
};

/** The set of colors that applies right now, also after macOS switches between light and dark. */
export function useThemeSet(): ThemeSet {
    const isDark = useSyncExternalStore(follow, () => dark.matches);
    return themeSet(useStore((state) => state.data.settings.theme), isDark);
}
