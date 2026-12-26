import { useLayoutEffect, useRef } from 'react';

/** Folds a bar step by step until everything fits in one row. What each step folds is in the CSS under `data-fold`. */
export function useFold(stages: number) {
    const bar = useRef<HTMLElement>(null);
    useLayoutEffect(() => {
        const element = bar.current;
        const last = element?.lastElementChild;
        if (!element || !last) return;
        const fold = () => {
            const end = element.getBoundingClientRect().right - parseFloat(getComputedStyle(element).paddingRight);
            element.dataset.measuring = '';
            for (let stage = 0; stage <= stages; stage++) {
                element.dataset.fold = Array.from({ length: stage }, (_, index) => index + 1).join(' ');
                if (last.getBoundingClientRect().right <= end + 0.5) break;
            }
            delete element.dataset.measuring;
        };
        fold();
        const observer = new ResizeObserver(fold);
        for (const target of [element, ...element.children]) observer.observe(target);
        return () => observer.disconnect();
    });
    return bar;
}
