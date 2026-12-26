import { useEffect } from 'react';
import type { View } from '../../shared/types.ts';
import { attempt, showBeside, showShell, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { keepPreviewPlace, previewPlace } from '../lib/preview-memory.ts';
import { getState, notice, setState, useStore } from '../lib/store.ts';
import { findView, placeOnScreen, readPlaces, type SavedView, type Workplace } from './places.ts';
import { t } from '../../texts/index.ts';

const KEPT = 'workplaces';
const COLUMNS = 'columns:';
/** Widths and preview don't report themselves, so it looks regularly. */
const LOOK_EVERY = 3000;

function widthsNow(): Record<string, string> {
    const names = Object.keys(localStorage).filter((key) => key.startsWith(COLUMNS) && key !== `${COLUMNS}project`).sort();
    return Object.fromEntries(names.map((key) => [key, localStorage.getItem(key) ?? '']));
}

function keep(): void {
    const { data, view, beside, shells, workplaces } = getState();
    const found = placeOnScreen({ data, view, beside, shells, preview: previewPlace(view?.id ?? ''), widths: widthsNow() });
    if (!found || JSON.stringify(workplaces[found.project]) === JSON.stringify(found.place)) return;
    const next = { ...workplaces, [found.project]: found.place };
    localStorage.setItem(KEPT, JSON.stringify(next));
    setState({ workplaces: next });
}

/** Continuously remembers per project what is open. */
export function useWorkplaces(): void {
    const view = useStore((state) => state.view);
    const beside = useStore((state) => state.beside);
    const shells = useStore((state) => state.shells);
    const panels = useStore((state) => state.data.settings.panels);
    useEffect(() => setState({ workplaces: readPlaces(localStorage.getItem(KEPT)) }), []);
    useEffect(keep, [view, beside, shells, panels]);
    useEffect(() => {
        const timer = setInterval(keep, LOOK_EVERY);
        addEventListener('pagehide', keep);
        return () => {
            clearInterval(timer);
            removeEventListener('pagehide', keep);
        };
    }, []);
}

async function reopen(saved: SavedView): Promise<View | undefined> {
    const found = findView(saved, getState().data);
    if (!found) return undefined;
    if ('view' in found) return found.view;
    const terminal = await attempt(() => api.request('openSession', found.resume));
    return terminal && { kind: 'terminal', id: terminal.id };
}

/** The columns only read their widths when being built, so once anew afterwards. */
function restoreWidths(widths: Workplace['widths']): void {
    const changed = Object.entries(widths).filter(([key, value]) => key.startsWith(COLUMNS) && localStorage.getItem(key) !== value);
    if (changed.length === 0) return;
    for (const [key, value] of changed) localStorage.setItem(key, value);
    setState({ columnsRound: getState().columnsRound + 1 });
}

async function askForServer(path: string, { hadServer, scripts }: Workplace): Promise<void> {
    if (!hadServer || getState().data.services.some((service) => service.isDev && service.repo === path)) return;
    const known = (await attempt(() => api.request('devScripts', path))) ?? [];
    const own = known.filter((script) => scripts.includes(script));
    if (known.length > 0) setState({ overlay: 'servers', serverWish: { project: path, scripts: own.length > 0 ? own : known, isKnown: own.length > 0 } });
}

/** Opens a project the way it last was. */
export async function resumeWorkplace(path: string): Promise<void> {
    const place = getState().workplaces[path];
    if (!place) return;
    const main = await reopen(place.main);
    if (!main) return notice(t.panels.theSessionFromBackThen);
    const beside = place.beside && (await reopen(place.beside));
    const { panels } = getState().data.settings;
    if (JSON.stringify(panels) !== JSON.stringify(place.panels)) await attempt(() => api.request('saveSettings', { panels: place.panels }));
    // If the window is still open, its preview knows best what it shows.
    if (!previewPlace(main.id).url && place.url) keepPreviewPlace(main.id, { url: place.url, simulators: place.simulators });
    if (place.side) keepPreviewPlace(main.id, { side: place.side });
    restoreWidths(place.widths);
    showView(main);
    setState({ beside: null });
    if (beside) showBeside(beside);
    if (main.kind === 'terminal') await showShell(main.id, place.isShell);
    await askForServer(path, place);
}
