import { useSyncExternalStore } from 'react';
import type { WidgetEntry } from '../../shared/widgets.ts';
import { zoomNow } from '../map/focus.ts';
import { cardOf, hostOf } from './hosts.ts';
import { KINDS } from './kinds.ts';

const KEY = 'widget-needs';
/** Smaller differences are not worth cards moving. */
const STEP = 10;
const LEAST = 84;
const AIR = 10;

/** Height in pixels that the content of each widget needs. Remembered, so that nothing jumps at the start. */
let needs: Record<string, number> = load();
const listeners = new Set<() => void>();

function load(): Record<string, number> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return typeof saved === 'object' && saved !== null ? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] >= LEAST)) : {};
    } catch {
        return {};
    }
}

function contentHeight(host: HTMLElement): number | undefined {
    const widget = host.querySelector<HTMLElement>('.widget');
    const [header, body] = [widget?.querySelector('header'), widget?.querySelector('.widget-body')];
    if (!header || !(body instanceof HTMLElement) || body.clientHeight === 0 || widget?.dataset.loading) return undefined;
    const top = body.getBoundingClientRect().top - body.scrollTop;
    const bottom = Math.max(top, ...[...body.children].map((child) => child.getBoundingClientRect().bottom));
    return Math.max(LEAST, Math.ceil(header.getBoundingClientRect().height + bottom - top + AIR));
}

/** Only measures at normal size. Zoomed in there is more room, there long lists simply show more. */
export function measureNeeds(widgets: WidgetEntry[]): void {
    if (zoomNow() !== 1) return;
    const next = Object.fromEntries(
        widgets.flatMap(({ id, kind }) => {
            const height = KINDS[kind].height ?? contentHeight(hostOf(cardOf(id))) ?? needs[id];
            if (height === undefined) return [];
            const known = needs[id];
            return [[id, known !== undefined && Math.abs(known - height) < STEP ? known : height]];
        }),
    );
    if (JSON.stringify(next) === JSON.stringify(needs)) return;
    needs = next;
    localStorage.setItem(KEY, JSON.stringify(needs));
    for (const listener of listeners) listener();
}

export function useNeeds(): Record<string, number> {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }, () => needs);
}
