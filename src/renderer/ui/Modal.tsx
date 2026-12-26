import type { ReactNode } from 'react';
import { CloseButton } from './Button.tsx';
import { useEscape } from './useEscape.ts';

interface ModalProps {
    label: string;
    onClose: () => void;
    children: ReactNode;
}

/** Lies above everything; Esc and a click beside it close. */
export function Modal({ label, onClose, children }: ModalProps) {
    useEscape(onClose);
    return (
        <div className="veil settings-veil" role="dialog" aria-modal="true" aria-label={label} onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
            {children}
        </div>
    );
}

export function ModalHeader({ title, onClose, isFocused = false }: { title: string; onClose: () => void; isFocused?: boolean }) {
    return (
        <header>
            <h2>{title}</h2>
            <span />
            <CloseButton autoFocus={isFocused} onClick={onClose} />
        </header>
    );
}
