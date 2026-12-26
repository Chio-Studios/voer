import { useEffect, useRef } from 'react';
import { useStore } from '../lib/store.ts';
import { focusLastTerminal } from '../lib/terminal-registry.ts';

/** When what lay above the window closes, typing continues where it was before. */
export function useReturnFocus(): void {
    const open = useStore(({ isMasterOpen, isGitHubOpen, arePadsOpen, overlay, handover, menu }) => [isMasterOpen, isGitHubOpen, arePadsOpen, overlay, handover, menu].filter(Boolean).length);
    const viewId = useStore((state) => state.view?.id);
    const before = useRef(open);
    useEffect(() => {
        const hasClosed = open < before.current;
        before.current = open;
        if (!hasClosed || !viewId) return;
        const frame = requestAnimationFrame(() => {
            const active = document.activeElement;
            // Whoever is still writing in a notepad or in the pinned master should stay there.
            if (!active || active === document.body || active.closest('.topbar')) focusLastTerminal(viewId);
        });
        return () => cancelAnimationFrame(frame);
    }, [open, viewId]);
}
