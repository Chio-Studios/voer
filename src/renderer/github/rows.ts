import type { KeyboardEvent, MouseEvent } from 'react';
import { getState, setState, type MenuItem } from '../lib/store.ts';

const ROWS = '[data-row], .widget-row > button:first-child';

/** Opens the details, or closes them if they are already open. */
export const toggleTask = (url: string): void => setState({ gitHubTask: getState().gitHubTask === url ? '' : url });

export const rowOf = (drawer: HTMLElement, id: string): HTMLElement | undefined => [...drawer.querySelectorAll<HTMLElement>('[data-row]')].find((row) => row.dataset.row === id);

/** Goes through the list with ↑ and ↓. `follows`: open details come along. */
export function walkRows(event: KeyboardEvent<HTMLElement>, drawer: HTMLElement, follows: boolean): void {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const { target } = event;
    if (!by || !(target instanceof HTMLElement) || event.altKey || event.metaKey || event.ctrlKey) return;
    const isSearch = target instanceof HTMLInputElement;
    if (target.matches('textarea, select') || (isSearch && by < 0)) return;
    const rows = [...drawer.querySelectorAll<HTMLElement>(ROWS)];
    const { gitHubTask } = getState();
    const own = isSearch ? null : target.closest('li')?.querySelector<HTMLElement>(ROWS);
    const from = own && rows.includes(own) ? own : isSearch || target.closest('.gh-list') ? undefined : rowOf(drawer, gitHubTask);
    // From a heading or “show more” it goes to the row that is next on the screen.
    const beside = () => {
        const isBelow = (row: HTMLElement) => (target.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
        return by > 0 ? rows.find(isBelow) : rows.findLast((row) => !isBelow(row));
    };
    const next = from ? rows[rows.indexOf(from) + by] : target.closest('.gh-list') ? beside() : rows[0];
    event.preventDefault();
    if (!next) return;
    next.focus();
    if (gitHubTask && follows && next.dataset.task !== undefined) setState({ gitHubTask: next.dataset.row ?? '' });
}

/** Where a menu opens: at the mouse, and with the keyboard at the button. */
export function menuSpot(event: MouseEvent<HTMLElement>): { x: number; y: number } {
    if (event.detail > 0 || event.type === 'contextmenu') return { x: event.clientX, y: event.clientY };
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    return { x: left, y: bottom + 4 };
}

export const openMenu = (event: MouseEvent<HTMLElement>, title: string, items: MenuItem[]): void => setState({ menu: { ...menuSpot(event), title, items } });
