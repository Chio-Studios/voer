/** How many lines fit completely. Rounding must not cost a line. */
export const wholeLines = (height: number, line: number) => (line > 0 ? Math.floor((height + 1) / line) : 0);

const claimOf = (body: Element) => body.querySelector<HTMLElement>(':scope > .claim');

/** Shows only whole lines of a text that has to make room for what is below it, with “…” at the end. First everything is written, then read, then written, so that it costs one layout and not one per card. */
export function fitClaims(bodies: Iterable<Element>): void {
    const claims = [...bodies].flatMap((body) => claimOf(body) ?? []);
    for (const { style } of claims) {
        style.removeProperty('-webkit-line-clamp');
        style.removeProperty('visibility');
    }
    const cut = claims.flatMap((claim) => {
        const { clientHeight: height, scrollHeight } = claim;
        if (height === 0 && !claim.checkVisibility()) return [];
        const line = Number.parseFloat(getComputedStyle(claim).lineHeight);
        return scrollHeight > height + 1 && Math.abs(height / line - Math.round(height / line)) * line > 1 ? [{ claim, lines: wholeLines(height, line) }] : [];
    });
    for (const { claim, lines } of cut) {
        if (lines > 0) claim.style.setProperty('-webkit-line-clamp', String(lines), 'important');
        else claim.style.visibility = 'hidden';
    }
}

const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => fitClaims(entries.map(({ target }) => target))) : undefined;

/** Keeps an eye on the size of a card. The answer ends it. */
export function keepWholeLines(body: Element): () => void {
    sizes?.observe(body);
    return () => sizes?.unobserve(body);
}
