interface Spot {
    x: number;
    y: number;
    /** Size of the letters, or width of the sign. */
    size: number;
}

/** Where title and sign of a card are. */
export interface Anchors {
    title: Spot;
    sign: Spot | undefined;
}

const spotOf = (element: Element, isText: boolean): Spot => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const size = isText ? Number.parseFloat(getComputedStyle(element).fontSize) : width;
    // Of a title over several lines the first one counts.
    const line = isText ? Math.min(height, size * 1.3) : height;
    return { x: left, y: top + line / 2, size };
};

/** Where something is once the window it is in is large. While it grows it is drawn smaller. */
function atFullSize(element: Element, isText: boolean): Spot & { width: number } {
    const spot = spotOf(element, isText);
    const { width } = element.getBoundingClientRect();
    const layer = element.closest<HTMLElement>('main > .layer');
    if (!layer?.offsetWidth) return { ...spot, width };
    const now = layer.getBoundingClientRect();
    const main = (layer.parentElement ?? layer).getBoundingClientRect();
    const scale = now.width / layer.offsetWidth || 1;
    return { x: main.left + layer.offsetLeft + (spot.x - now.left) / scale, y: main.top + layer.offsetTop + (spot.y - now.top) / scale, size: isText ? spot.size : spot.size / scale, width: width / scale };
}

/** Where they are on a card of this size, whatever size it has right now. The answer counts from the corner of the card. */
export function anchorsAt(card: HTMLElement, w: number, h: number): Anchors | undefined {
    const probe = card.cloneNode(true) as HTMLElement;
    Object.assign(probe.style, { width: `${w}px`, height: `${h}px`, transform: 'none', visibility: 'hidden' });
    probe.hidden = false;
    card.parentElement?.append(probe);
    const corner = probe.getBoundingClientRect();
    const seen = (selector: string) => [...probe.querySelectorAll(selector)].find((entry) => entry.getClientRects().length > 0);
    const [title, sign] = [seen(':scope > .body > .title, :scope > .line-view .line-title'), seen(':scope > .body > .head > .sign, :scope > .line-view > .sign')];
    const from = (spot: Spot): Spot => ({ ...spot, x: spot.x - corner.left, y: spot.y - corner.top });
    const found = title && { title: from(spotOf(title, true)), sign: sign && from(spotOf(sign, false)) };
    probe.remove();
    return found;
}

/** Between two places, soft at both ends. */
export function onTheWay(from: Spot, to: Spot, share: number): Spot {
    const part = share * share * (3 - 2 * share);
    return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, size: from.size * (to.size / from.size) ** part };
}

interface Traveller {
    element: HTMLElement;
    original: Element;
    from: Spot;
    to: Spot;
}

/** Title and sign of a session wander from its card to the head of its window, and back. They are copies, the originals wait invisibly at both ends. */
export class Travel {
    private travellers: Traveller[] = [];
    private card: HTMLElement | undefined;
    private box: HTMLElement | undefined;

    get isOn(): boolean {
        return this.box !== undefined;
    }

    isOf(card: HTMLElement | undefined): boolean {
        return this.isOn && this.card === card;
    }

    /** `from`: where the card has them, counted from its corner. Without a head to go to nothing happens. */
    begin(card: HTMLElement, from: Anchors): void {
        this.end();
        const name = card.querySelector(':scope > .body > .title')?.textContent;
        const title = [...document.querySelectorAll('.topbar .tab b, main > .layer:not([hidden]) .panel > header h2')].find((entry) => entry.textContent === name);
        const sign = title?.parentElement?.querySelector('.sign');
        if (!title) return;
        const box = document.createElement('div');
        box.className = 'travel';
        box.inert = true;
        const add = (original: Element, start: Spot, isText: boolean) => {
            const element = original.cloneNode(true) as HTMLElement;
            const { width, ...to } = atFullSize(original, isText);
            const style = getComputedStyle(original);
            const holder = document.createElement('span');
            if (isText) Object.assign(element.style, { font: style.font, color: style.color, maxWidth: `${Math.max(width, 40)}px` });
            holder.append(element);
            box.append(holder);
            this.travellers.push({ element: holder, original, from: start, to });
        };
        add(title, from.title, true);
        if (sign && from.sign) add(sign, from.sign, false);
        for (const { original } of this.travellers) original.toggleAttribute('data-underway', true);
        card.toggleAttribute('data-travelling', true);
        document.body.append(box);
        [this.card, this.box] = [card, box];
    }

    /** `share`: 0 on the card, 1 in the window. `corner`: where the card is now, they ride along on it. */
    move(share: number, corner: { x: number; y: number }): void {
        for (const { element, from, to } of this.travellers) {
            const { x, y, size } = onTheWay({ ...from, x: from.x + corner.x, y: from.y + corner.y }, to, Math.min(1, Math.max(0, share)));
            element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(size / to.size).toFixed(3)}) translateY(-50%)`;
        }
    }

    end(): void {
        for (const { original } of this.travellers) original.removeAttribute('data-underway');
        this.card?.removeAttribute('data-travelling');
        this.box?.remove();
        [this.travellers, this.card, this.box] = [[], undefined, undefined];
    }
}
