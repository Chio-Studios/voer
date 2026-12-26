import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';

const narrow = matchMedia('(max-width: 1999px)');
const watch = (changed: () => void) => {
    narrow.addEventListener('change', changed);
    return () => narrow.removeEventListener('change', changed);
};

export function useBars(): void {
    const bars = useStore((state) => state.data.settings.bars);
    const isNarrow = useSyncExternalStore(watch, () => narrow.matches);
    const isCompact = bars === 'compact' || (bars === 'auto' && isNarrow);
    useEffect(() => {
        document.documentElement.dataset.bars = isCompact ? 'compact' : 'tall';
    }, [isCompact]);
}

/** Only in the main window: the macOS buttons sit centered, even if the bar needs a second row. */
export function useCenteredWindowButtons(): void {
    const { bars, textScale } = useStore((state) => state.data.settings);
    const isNarrow = useSyncExternalStore(watch, () => narrow.matches);
    useEffect(() => {
        const firstRow = document.querySelector('.topbar > .bar-set')?.getBoundingClientRect();
        if (firstRow) void api.request('centerWindowButtons', (firstRow.top + firstRow.bottom) * textScale);
    }, [bars, textScale, isNarrow]);
}
