const hosts = new Map<string, HTMLElement>();
const PREFIX = 'widget:';

export const cardOf = (id: string) => `${PREFIX}${id}`;
export const widgetOf = (card: string) => card.slice(PREFIX.length);

/** The place in the card into which React draws the widget. The map only moves it. */
export function hostOf(card: string): HTMLElement {
    const known = hosts.get(card);
    if (known) return known;
    const host = document.createElement('div');
    host.className = 'widget-host';
    hosts.set(card, host);
    return host;
}
