import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { getState } from '../lib/store.ts';
import { focusLastTerminal } from '../lib/terminal-registry.ts';
import { Button } from '../ui/Button.tsx';

const OPEN_AFTER = 130;
const CLOSE_AFTER = 280;

interface HoverMenuProps {
    label: ReactNode;
    /** For screen readers and as the name of the dropdown. */
    name: string;
    className: string;
    children: ReactNode;
    /** Opened from outside, for example through a button elsewhere. */
    isForced?: boolean;
    onClose?: () => void;
}

/** Dropdown in the bar: opens on hovering, a click keeps it open. */
export function HoverMenu({ label, name, className, children, isForced = false, onClose }: HoverMenuProps) {
    const [state, setState] = useState<'closed' | 'hover' | 'pinned'>('closed');
    const box = useRef<HTMLDivElement>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const isPinned = state === 'pinned' || isForced;
    const isOpen = state !== 'closed' || isForced;

    const close = () => {
        clearTimeout(timer.current);
        setState('closed');
        onClose?.();
        const viewId = getState().view?.id;
        if (!viewId) return;
        setTimeout(() => {
            const active = document.activeElement;
            if (!active || active === document.body || active.closest('.topbar')) focusLastTerminal(viewId);
        }, 0);
    };
    const latestClose = useRef(close);
    latestClose.current = close;

    useEffect(() => () => clearTimeout(timer.current), []);
    useEffect(() => {
        if (!isPinned) return;
        // A click into the preview only arrives here as a change of keyboard focus.
        const leave = (event: Event) => event.target instanceof Node && !box.current?.contains(event.target) && latestClose.current();
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            // Esc first takes away an open question, only the next one closes the dropdown.
            if (!box.current?.querySelector('[data-asking]')) latestClose.current();
        };
        addEventListener('pointerdown', leave, true);
        addEventListener('focusin', leave, true);
        addEventListener('keydown', onKey, true);
        return () => {
            removeEventListener('pointerdown', leave, true);
            removeEventListener('focusin', leave, true);
            removeEventListener('keydown', onKey, true);
        };
    }, [isPinned]);

    const hover = (event: PointerEvent, next: 'closed' | 'hover') => {
        if (event.pointerType !== 'mouse') return;
        clearTimeout(timer.current);
        if (!isPinned) timer.current = setTimeout(() => setState(next), next === 'hover' ? OPEN_AFTER : CLOSE_AFTER);
    };
    // `onPointerEnter` does not fire in React if the element the mouse comes from is gone by now.
    return (
        <div ref={box} className={`bar-menu ${className}`} onPointerOver={(event) => hover(event, 'hover')} onPointerLeave={(event) => hover(event, 'closed')}>
            <Button className="bar-cell" aria-expanded={isOpen} aria-label={name} onClick={() => (isPinned ? close() : (clearTimeout(timer.current), setState('pinned')))}>
                {label}
            </Button>
            {isOpen && (
                <div className="bar-drop" role="dialog" aria-label={name} onPointerDown={() => (clearTimeout(timer.current), setState('pinned'))}>
                    {children}
                </div>
            )}
        </div>
    );
}
