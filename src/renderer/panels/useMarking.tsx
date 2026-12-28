import type { WebviewTag } from 'electron';
import { useState, type ReactNode, type RefObject } from 'react';
import { attempt } from '../lib/actions.ts';
import { useWorkSource } from '../lib/work-source.ts';
import { CANCEL_SCRIPT, markedText, PICK_SCRIPT, readMarked, type Marked } from '../lib/marking.ts';
import { getState, notice } from '../lib/store.ts';
import { AskBox, type AskTarget } from './AskBox.tsx';
import { t } from '../../texts/index.ts';

const AROUND = 14;

interface Marking {
    isPicking: boolean;
    toggle: () => void;
    /** Frame and input above the page. */
    overlay: ReactNode;
}

/** The marking mode of the preview. */
export function useMarking(web: RefObject<WebviewTag | null>, url: string, target: AskTarget): Marking {
    const [isPicking, setPicking] = useState(false);
    const source = useWorkSource();
    const [marked, setMarked] = useState<Marked>();
    const toggle = async () => {
        const view = web.current;
        if (!view) return;
        if (isPicking) {
            // After a page change there is nothing left to cancel, the mode ends anyway.
            setPicking(false);
            return void view.executeJavaScript(CANCEL_SCRIPT);
        }
        setMarked(undefined);
        setPicking(true);
        view.focus();
        try {
            setMarked(readMarked(await view.executeJavaScript(PICK_SCRIPT)));
        } catch {
            notice(t.panels.nothingCanBeMarked);
        }
        setPicking(false);
    };
    const compose = async (request: string) => {
        if (!marked) return request;
        const { x, y, width, height } = marked.rect;
        const left = Math.max(0, Math.round(x - AROUND));
        const top = Math.max(0, Math.round(y - AROUND));
        const area = { x: left, y: top, width: Math.round(width + 2 * AROUND), height: Math.round(height + 2 * AROUND) };
        const id = web.current?.getWebContentsId();
        const picture = id === undefined ? '' : await attempt(() => source.picture(id, area));
        return markedText(request, url, marked, picture ?? '');
    };
    const page = marked ? web.current?.getBoundingClientRect() : undefined;
    // The page always runs at its original size, the interface around it may be enlarged.
    const scale = getState().data.settings.textScale;
    const overlay = marked && page && (
        <>
            <div className="marked-frame" style={{ left: page.x + marked.rect.x / scale, top: page.y + marked.rect.y / scale, width: marked.rect.width / scale, height: marked.rect.height / scale }} />
            <AskBox x={page.x + marked.rect.x / scale} y={page.y + (marked.rect.y + marked.rect.height) / scale + 8} subject={marked.components[0] ?? marked.elements[0] ?? t.panels.markedArea} compose={compose} {...target} onClose={() => setMarked(undefined)} />
        </>
    );
    return { isPicking, toggle: () => void toggle(), overlay };
}
