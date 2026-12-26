import type { WebviewTag } from 'electron';
import { useEffect, type RefObject } from 'react';
import type { PreviewUse, PreviewWidth } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';

const LOOK = 40;

interface Options {
    terminalId: string | undefined;
    web: RefObject<WebviewTag | null>;
    hasPage: boolean;
    onWidth: (width: PreviewWidth) => void;
}

/** Connects the preview with the Claude window it belongs to, so that Claude can use it. */
export function usePreviewUse({ terminalId, web, hasPage, onWidth }: Options): PreviewUse | undefined {
    const use = useStore((state) => state.data.previews.find((entry) => entry.terminalId === terminalId));
    const isActing = use?.isActing === true;

    useEffect(() => {
        const view = web.current;
        if (!view || !terminalId) return;
        const register = () => void attempt(() => api.request('registerPreview', terminalId, view.getWebContentsId()));
        view.addEventListener('dom-ready', register);
        return () => void view.removeEventListener('dom-ready', register);
    }, [web, terminalId, hasPage]);

    // A click by Claude pulls the keyboard into the page, what someone is typing in the terminal would then land there.
    useEffect(() => {
        const view = web.current;
        if (!isActing || !view) return;
        let before = document.activeElement;
        const giveBack = () => {
            if (document.activeElement !== view) before = document.activeElement;
            else if (before instanceof HTMLElement && before !== view) before.focus({ preventScroll: true });
        };
        view.addEventListener('focus', giveBack);
        const timer = setInterval(giveBack, LOOK);
        return () => {
            clearInterval(timer);
            view.removeEventListener('focus', giveBack);
        };
    }, [web, isActing]);

    const width = use?.width;
    useEffect(() => {
        if (width) onWidth(width.value);
    }, [width?.at]);
    return use;
}
