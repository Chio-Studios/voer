import { useEffect, useEffectEvent } from 'react';

/** Catches Esc before it reaches the terminal or the map. */
export function useEscape(onEscape: () => void): void {
    const handle = useEffectEvent(onEscape);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            handle();
        };
        addEventListener('keydown', onKey, true);
        return () => removeEventListener('keydown', onKey, true);
    }, []);
}
