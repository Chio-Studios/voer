import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import type { IconName } from './Icon.tsx';

const EDGE = 8;

interface PopoverProps {
    label: ReactNode;
    icon?: IconName;
    children: ReactNode;
    title?: string;
    className?: string;
    isAlert?: boolean;
    isSmall?: boolean;
    isMiddle?: boolean;
    /** Opens to the right, for buttons at the left edge. */
    isLeft?: boolean;
}

export function Popover({ label, icon, children, title, className = '', isAlert = false, isSmall = false, isMiddle = false, isLeft = false }: PopoverProps) {
    const [isOpen, setOpen] = useState(false);
    const box = useRef<HTMLSpanElement>(null);
    const content = useRef<HTMLDivElement>(null);
    // Next to a narrow window a wide field would otherwise stick out of the picture.
    useLayoutEffect(() => {
        const element = content.current;
        if (!isOpen || !element) return;
        const { left, right } = element.getBoundingClientRect();
        element.style.translate = `${Math.max(EDGE - left, Math.min(0, innerWidth - EDGE - right))}px`;
    }, [isOpen]);
    useEffect(() => {
        if (!isOpen) return;
        const close = (event: Event) => {
            if (event instanceof KeyboardEvent ? event.key === 'Escape' : event.target instanceof Node && !box.current?.contains(event.target)) setOpen(false);
        };
        addEventListener('pointerdown', close, true);
        addEventListener('keydown', close, true);
        return () => {
            removeEventListener('pointerdown', close, true);
            removeEventListener('keydown', close, true);
        };
    }, [isOpen]);
    return (
        <span ref={box} className={`popover ${className}`}>
            <Button icon={icon} aria-expanded={isOpen} title={title} className={isAlert ? 'lit' : ''} onClick={() => setOpen(!isOpen)}>
                {label}
            </Button>
            {isOpen && <div ref={content} className="popover-box scroll" data-small={isSmall || undefined} data-middle={isMiddle || undefined} data-left={isLeft || undefined}>{children}</div>}
        </span>
    );
}
