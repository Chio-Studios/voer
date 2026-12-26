import { screenRect } from './attention.ts';
import type { Wire } from './draw.ts';
import { isWaiting } from './graph.ts';
import { centerOf, isWide, type Item, type Scene } from './scene.ts';

export const MAX_LIT = 18;

/** What the card in view is connected with; in the table also through a shared project. */
export function linkedTo({ graph, arrangement, focused }: Scene): Set<string> {
    if (!focused) return new Set();
    const direct = graph.neighbors.get(focused) ?? new Set<string>();
    if (!arrangement.table) return direct;
    const all = new Set(direct);
    for (const id of direct) for (const other of graph.neighbors.get(id) ?? []) all.add(other);
    all.delete(focused);
    return all;
}

/** The visible connections, with the word that stands on each. */
export function wiresOf({ items, graph, options, focused }: Scene): { wires: Wire[]; verbs: string[] } {
    const wires: Wire[] = [];
    const verbs: string[] = [];
    const drawn = new Set<string>();
    let lit = 0;
    const shownOf = (id: string): Item | undefined => {
        const item = items.get(id);
        if (item?.isShown) return item;
        const folder = items.get(item?.parent ?? '');
        return folder?.isShown && !isWide(folder) ? folder : undefined;
    };
    for (const edge of graph.edges) {
        const from = shownOf(edge.from);
        const to = shownOf(edge.to);
        if (!from || !to || from === to) continue;
        const key = `${from.id}>${to.id}`;
        const isLit = from.id === focused || to.id === focused;
        if (drawn.has(key) || (isLit && ++lit > MAX_LIT)) continue;
        // Between folders there are hundreds of links, in the background they would just be a tangle.
        if (!isLit && (from.node.kind === 'folder' || to.node.kind === 'folder' || (options.layout === 'map' && !from.node.isOpen && from.node.kind === 'session' && edge.isMinor))) continue;
        drawn.add(key);
        wires.push({ from: centerOf(screenRect(from)), to: centerOf(screenRect(to)), side: wires.length % 2 ? -1 : 1, direction: from.id === focused ? 'out' : to.id === focused ? 'in' : 'none', isAlert: isLit && (isWaiting(from.node) || isWaiting(to.node)) });
        verbs.push(edge.verb);
    }
    return { wires, verbs };
}
