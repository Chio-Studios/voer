/** What of an old card stays: the same element for what is the same, and for what only has another content. */
export interface Changes {
    /** Words, numbers or a drawing are different now. */
    changed: Element[];
    /** A number (`data-count`) has another value. What it shows is up to whoever counts. */
    counted: Element[];
    /** Was not there before. */
    added: Element[];
}

const TEXT = 3;
const isText = (node: Node): node is Text => node.nodeType === TEXT;
/** These only say how something is right now, not what it is. */
const STATES = new Set(['on', 'top', 'tight']);

function keyOf(node: Node): string {
    if (isText(node)) return 'text';
    const element = node as Element;
    const kind = (element.getAttribute('class') ?? '').split(' ').find((name) => name && !STATES.has(name));
    return `${node.nodeName} ${element.getAttribute('data-key') ?? kind ?? ''}`;
}

/** Finds an old node for each new one: first the ones that are completely the same, then those of the same kind. In order, so nothing has to change places. */
function partners(before: Node[], after: Node[]): (Node | undefined)[] {
    const found: (Node | undefined)[] = after.map(() => undefined);
    const pair = (isMatch: (old: Node, next: Node) => boolean) => {
        let from = 0;
        after.forEach((next, index) => {
            const known = found[index];
            if (known) return void (from = before.indexOf(known) + 1);
            const nextKnown = found.slice(index + 1).find((entry) => entry !== undefined);
            const until = nextKnown ? before.indexOf(nextKnown) : before.length;
            const place = before.findIndex((old, at) => at >= from && at < until && isMatch(old, next));
            if (place < 0) return;
            found[index] = before[place];
            from = place + 1;
        });
    };
    pair((old, next) => old.isEqualNode(next));
    pair((old, next) => keyOf(old) === keyOf(next));
    return found;
}

function takeAttributes(old: Element, next: Element, changes: Changes): void {
    for (const name of old.getAttributeNames()) if (!next.hasAttribute(name)) old.removeAttribute(name);
    for (const name of next.getAttributeNames()) {
        const value = next.getAttribute(name) ?? '';
        if (old.getAttribute(name) === value) continue;
        old.setAttribute(name, value);
        if (name === 'data-count') changes.counted.push(old);
    }
}

function morphInto(parent: Element, after: Node[], changes: Changes): void {
    // What is only passing by, such as a wave or a light, is not part of the content.
    const before = [...parent.childNodes].filter((node) => isText(node) || !(node as Element).hasAttribute('data-passing'));
    const kept = partners(before, after);
    for (const old of before) if (!kept.includes(old)) parent.removeChild(old);
    after.forEach((next, index) => {
        const old = kept[index];
        if (!old) {
            parent.insertBefore(next, parent.childNodes[index] ?? null);
            if (isText(next)) changes.changed.push(parent);
            else changes.added.push(next as Element);
        } else if (isText(old)) {
            if (old.data === (next as Text).data) return;
            old.data = (next as Text).data;
            changes.changed.push(parent);
        } else if (!old.isEqualNode(next)) {
            takeAttributes(old as Element, next as Element, changes);
            if (!(next as Element).hasAttribute('data-count')) morphInto(old as Element, [...next.childNodes], changes);
        }
    });
}

/** Turns what is in `parent` into `after` and touches only what differs. */
export function morph(parent: Element, after: Node[]): Changes {
    const changes: Changes = { changed: [], counted: [], added: [] };
    morphInto(parent, after, changes);
    return changes;
}

/** If the same part changes again faster than this, it is there at once, otherwise a working session would never come to rest. */
export const RESTLESS = 1500;

/** Remembers when each part had another content last. */
export class Pace {
    private readonly changedAt = new WeakMap<object, number>();

    /** Which of the parts that change now have only just changed. */
    restless<Part extends object>(parts: Set<Part>, now: number): Set<Part> {
        const found = new Set([...parts].filter((part) => now - (this.changedAt.get(part) ?? -Infinity) < RESTLESS));
        for (const part of parts) this.changedAt.set(part, now);
        return found;
    }
}
