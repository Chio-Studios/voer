import { useState } from 'react';
import { useStore } from '../lib/store.ts';

/** Persists beyond closing the drawer, otherwise dismissed things would open again every time. */
let hiddenAt = 0;

/** If the master shows something new, its preview opens by itself. */
export function useMasterPreview(terminalId: string | undefined) {
    const newest = useStore((state) => state.data.pages.find((page) => page.terminalId === terminalId)?.at ?? 0);
    const [isWanted, setWanted] = useState(false);
    const [closedAt, setClosedAt] = useState(hiddenAt);
    const isOpen = isWanted || newest > closedAt;
    const close = () => {
        hiddenAt = newest;
        setClosedAt(newest);
        setWanted(false);
    };
    return { isOpen, close, toggle: () => (isOpen ? close() : setWanted(true)) };
}
