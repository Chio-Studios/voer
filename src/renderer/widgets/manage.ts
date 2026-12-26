import type { WidgetEntry } from '../../shared/widgets.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { getState } from '../lib/store.ts';

export const saveWidgets = (widgets: WidgetEntry[]) => attempt(() => api.request('saveSettings', { widgets }));

/** A new widget is at the front so that it is seen right away. */
export function putWidget(entry: WidgetEntry): Promise<unknown> {
    const { widgets } = getState().data.settings;
    const isKnown = widgets.some(({ id }) => id === entry.id);
    return saveWidgets(isKnown ? widgets.map((widget) => (widget.id === entry.id ? entry : widget)) : [entry, ...widgets]);
}

export const removeWidget = (id: string) => saveWidgets(getState().data.settings.widgets.filter((widget) => widget.id !== id));
