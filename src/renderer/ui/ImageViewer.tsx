import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button.tsx';
import { t } from '../../texts/index.ts';

/** Up to here single dots are what counts, blurred they could not be seen. */
const SMALL = 96;

interface ImageViewerProps {
    /** Empty as long as the image is still loading. */
    url: string;
    label: string;
    caption: string;
    index: number;
    amount: number;
    /** For pictures that may be transparent. */
    isOnPattern?: boolean;
    onStep: (index: number) => void;
    onClose: () => void;
    /** What else can be done with this image. */
    actions?: ReactNode;
}

/** An image above the whole window; arrow keys browse, Esc and a click close. */
export function ImageViewer({ url, label, caption, index, amount, isOnPattern = false, onStep, onClose, actions }: ImageViewerProps) {
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
            else if (event.key === 'ArrowLeft') onStep(Math.max(0, index - 1));
            else if (event.key === 'ArrowRight') onStep(Math.min(amount - 1, index + 1));
            else return;
            event.preventDefault();
            event.stopPropagation();
        };
        addEventListener('keydown', onKey, true);
        return () => removeEventListener('keydown', onKey, true);
    }, [index, amount, onStep, onClose]);
    return createPortal(
        <div className="gallery" role="dialog" aria-label={t.lib.images} onClick={onClose}>
            {url && <img src={url} alt={label} className={isOnPattern ? 'on-pattern' : undefined} onLoad={({ currentTarget }) => currentTarget.classList.toggle('is-small', isOnPattern && currentTarget.naturalWidth > 0 && currentTarget.naturalWidth <= SMALL)} />}
            <footer onClick={(event) => event.stopPropagation()}>
                <Button disabled={index === 0} onClick={() => onStep(index - 1)}>
                    {t.lib.back}
                </Button>
                <span>
                    {index + 1} {t.lib.of} {amount}, {caption}
                </span>
                <Button disabled={index === amount - 1} onClick={() => onStep(index + 1)}>
                    {t.lib.next}
                </Button>
                {actions}
            </footer>
        </div>,
        document.body,
    );
}
