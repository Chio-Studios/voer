export interface Target {
    selector?: string;
    text?: string;
    /** Which match is meant, starting at 1. */
    number?: number;
}

export interface MarkWish extends Target {
    label: string;
}

/**
 * Runs in the page, in a JavaScript world of its own that the page's code cannot reach.
 * It is a function here so that TypeScript checks it; its source text is transferred, so it must not use anything from outside.
 */
function install() {
    const INTERACTIVE = 'button, a[href], input, select, textarea, summary, label, [contenteditable=""], [contenteditable="true"], [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"]';
    const SILENT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE']);
    const TYPED = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const plain = (value: string | null | undefined) => (value ?? '').replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
    const squash = (value: string | null | undefined) => (value ?? '').replace(/[\s\u00ad]+/g, '').toLowerCase();
    let overlay: HTMLElement | undefined;

    const everything = (root: Document | ShadowRoot | Element): Element[] =>
        [...root.querySelectorAll('*')].flatMap((element) => (element === overlay || SILENT.has(element.tagName) ? [] : element.shadowRoot ? [element, ...everything(element.shadowRoot)] : [element]));
    const isShown = (element: Element) => element.getClientRects().length > 0 && element.checkVisibility({ visibilityProperty: true });
    const labelsOf = (element: Element) => ('labels' in element ? [...((element as HTMLInputElement).labels ?? [])].map((label) => label.textContent) : []);
    const names = (element: Element) => {
        const ids = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
        const isPressed = element instanceof HTMLInputElement && /^(submit|button|reset)$/.test(element.type);
        return [element.getAttribute('aria-label'), ...ids.map((id) => document.getElementById(id)?.textContent), ...labelsOf(element), element.getAttribute('placeholder'), element.getAttribute('alt'), element.getAttribute('title'), isPressed ? (element as HTMLInputElement).value : ''].filter(Boolean);
    };
    const nameOf = (element: Element) => plain(names(element)[0] || (element as HTMLElement).innerText || element.textContent).slice(0, 120);
    const describe = (element: Element) => `<${element.tagName.toLowerCase()}>${element.id ? `#${element.id}` : ''}${nameOf(element) ? ` “${nameOf(element).slice(0, 80)}”` : ''}`;

    const byText = (wanted: string, pool: Element[]) => {
        const holds = (element: Element) => squash(element.textContent).includes(wanted);
        const found = new Map<Element, number>();
        for (const element of pool) {
            const isNamed = names(element).map(squash).some((name) => name.includes(wanted));
            if (!isNamed && (!holds(element) || [...element.children].some((child) => !SILENT.has(child.tagName) && holds(child)))) continue;
            const around = element.closest(INTERACTIVE);
            const best = around && squash(around.textContent) === wanted ? around : element;
            const isExact = squash(best.textContent) === wanted || names(best).some((name) => squash(name) === wanted);
            found.set(best, (isExact ? 0 : 2) + (best.matches(INTERACTIVE) ? 0 : 1));
        }
        return [...found].filter(([element]) => isShown(element)).sort((a, b) => a[1] - b[1]).map(([element]) => element);
    };
    const findAll = ({ selector, text }: Target) => {
        const pool = everything(document);
        const matching = selector ? pool.filter((element) => element.matches(selector) && isShown(element)) : pool;
        if (!text) return matching;
        const wanted = squash(text);
        return selector ? matching.filter((element) => [element.textContent, ...names(element)].some((name) => squash(name).includes(wanted))) : byText(wanted, pool);
    };
    const find = async (target: Target, patience: number) => {
        const until = Date.now() + patience;
        for (;;) {
            const found = findAll(target);
            const element = found[(target.number ?? 1) - 1];
            if (element || Date.now() > until) return { element, count: found.length };
            await wait(100);
        }
    };
    const settle = async (element: Element) => {
        const place = () => Object.values(element.getBoundingClientRect().toJSON() as Record<string, number>).join();
        for (let round = 0, last = ''; round < 25 && last !== place(); round++) {
            last = place();
            await wait(60);
        }
    };
    const bringIntoView = async (element: Element) => {
        const { top, bottom, left, right } = element.getBoundingClientRect();
        const isInside = top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth;
        if (!isInside || !isReachable(element)) element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        await settle(element);
    };

    /** The part that no scrolling area around it cuts off. */
    const visibleRect = (element: Element) => {
        const own = element.getBoundingClientRect();
        let [left, top, right, bottom] = [Math.max(0, own.left), Math.max(0, own.top), Math.min(innerWidth, own.right), Math.min(innerHeight, own.bottom)];
        for (let around = element.parentElement; around && around !== document.body && around !== document.documentElement; around = around.parentElement) {
            // With `display: contents` an element has no area and does not cut anything off.
            if (getComputedStyle(around).overflow === 'visible' || around.getClientRects().length === 0) continue;
            const edge = around.getBoundingClientRect();
            [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
        }
        return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    };
    const under = (x: number, y: number) => {
        let hit = document.elementFromPoint(x, y);
        for (let inner = hit?.shadowRoot?.elementFromPoint(x, y); inner && inner !== hit; inner = hit?.shadowRoot?.elementFromPoint(x, y)) hit = inner;
        return hit;
    };
    const pointOf = (element: Element) => {
        const { x, y, width, height } = visibleRect(element);
        const spots = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]].map(([across = 0, down = 0]) => ({ x: x + width * across, y: y + height * down }));
        const isHit = (hit: Element | null) => hit !== null && (element.contains(hit) || hit.getRootNode() !== element.getRootNode() && hit.contains((element.getRootNode() as ShadowRoot).host ?? null) || hit.closest('label')?.control === element || (hit.contains(element) && getComputedStyle(element).pointerEvents === 'none'));
        return width > 0 && height > 0 ? { spot: spots.find((spot) => isHit(under(spot.x, spot.y))), cover: under(x + width / 2, y + height / 2) } : { spot: undefined, cover: null };
    };
    function isReachable(element: Element) {
        return pointOf(element).spot !== undefined;
    }

    const isTyped = (element: Element | null): element is HTMLInputElement | HTMLTextAreaElement => element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && TYPED.has(element.type));
    const focused = () => {
        let element = document.activeElement;
        while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
        return element;
    };
    const valueOf = (element: Element) => {
        if (element instanceof HTMLSelectElement) return plain(element.selectedOptions[0]?.textContent);
        if (element instanceof HTMLInputElement && element.type === 'password') return element.value ? '(hidden)' : '';
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value.slice(0, 200);
        return plain((element as HTMLElement).innerText).slice(0, 200);
    };
    const change = (element: Element) => {
        for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
    };
    const missing = ({ count }: { count: number }) => ({ problem: count ? `There are only ${count} matches.` : 'Not found.' });

    const marks: { wish: MarkWish; element: Element; frame: HTMLElement; tag: HTMLElement; soughtAt: number }[] = [];
    let place = '';
    const clear = () => {
        overlay?.remove();
        overlay = undefined;
        marks.length = 0;
    };
    const follow = () => {
        if (!overlay) return;
        if (location.pathname !== place) return clear();
        for (const mark of marks) {
            // When the page redraws, the old element is gone and an identical one is in its place.
            if (!mark.element.isConnected && Date.now() - mark.soughtAt > 400) {
                mark.soughtAt = Date.now();
                mark.element = findAll(mark.wish)[(mark.wish.number ?? 1) - 1] ?? mark.element;
            }
            const { x, y, width, height } = visibleRect(mark.element);
            const isVisible = mark.element.isConnected && width > 0 && height > 0;
            const above = y - 4 - mark.tag.offsetHeight;
            Object.assign(mark.frame.style, { display: isVisible ? 'block' : 'none', left: `${x - 4}px`, top: `${y - 4}px`, width: `${width + 8}px`, height: `${height + 8}px` });
            Object.assign(mark.tag.style, { display: isVisible ? 'block' : 'none', left: `${Math.max(0, Math.min(x - 4, innerWidth - mark.tag.offsetWidth))}px`, top: `${above >= 0 ? above : Math.min(y + height + 4, innerHeight - mark.tag.offsetHeight)}px` });
        }
        requestAnimationFrame(follow);
    };
    const mark = async (wishes: MarkWish[]) => {
        clear();
        const until = Date.now() + 5000;
        const found = [];
        for (const wish of wishes) found.push(await find(wish, Math.max(0, until - Date.now())));
        if (!found.some(({ element }) => element)) return found.map(({ count }) => ({ isFound: false, count }));
        overlay = document.createElement('div');
        overlay.setAttribute('aria-hidden', 'true');
        // As a popover the layer also lies above open dialogs.
        overlay.popover = 'manual';
        overlay.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;overflow:hidden;background:transparent;pointer-events:none;z-index:2147483647';
        const layer = overlay.attachShadow({ mode: 'closed' });
        found.forEach(({ element }, index) => {
            const wish = wishes[index];
            if (!element || !wish) return;
            const frame = document.createElement('div');
            frame.style.cssText = 'position:fixed;box-sizing:border-box;border:2px solid #38e8ff;border-radius:4px;background:rgba(56,232,255,.12);box-shadow:0 0 0 1px #05080d';
            const tag = document.createElement('div');
            tag.style.cssText = 'position:fixed;max-width:320px;padding:3px 8px;border-radius:4px;background:#38e8ff;color:#05080d;font:600 13px/1.35 system-ui,sans-serif;box-shadow:0 0 0 1px #05080d';
            tag.textContent = `${index + 1}${wish.label ? `  ${wish.label}` : ''}`;
            layer.append(frame, tag);
            marks.push({ wish, element, frame, tag, soughtAt: 0 });
        });
        document.documentElement.append(overlay);
        overlay.showPopover();
        place = location.pathname;
        if (marks[0]) await bringIntoView(marks[0].element);
        follow();
        return found.map(({ element, count }) => ({ isFound: element !== undefined, count, ...(element ? { what: describe(element) } : {}) }));
    };

    /** Prepares a click: get the element, wait until it rests, check whether it can really be hit there. */
    const aim = async (target: Target) => {
        const { element, count } = await find(target, 4000);
        if (!element) return missing({ count });
        await bringIntoView(element);
        const { spot, cover } = pointOf(element);
        const what = describe(element);
        if (!spot) return { problem: `${what} can't be hit${cover ? `, covered by ${describe(cover)}` : ''}.` };
        const isDisabled = element.matches(':disabled, [aria-disabled="true"]');
        // These fields open a macOS window that lies above the whole app.
        const opensMac = element instanceof HTMLSelectElement ? 'Dropdown, use type_preview with the text of the option in value' : element instanceof HTMLInputElement && /^(file|color)$/.test(element.type) ? 'Only the person can choose files and colors' : '';
        return { ...spot, what, count, isDisabled, opensMac };
    };
    const isHovered = async (target: Target) => ({ isHovered: (await find(target, 0)).element?.matches(':hover') === true });
    /** Sets fields directly that are not filled character by character; for all others only the content is selected. */
    const prepareTyping = async (target: Target | null, value: string, isAdded: boolean) => {
        const { element, count } = target ? await find(target, 4000) : { element: focused() ?? undefined, count: 1 };
        if (!element) return missing({ count });
        const field = element instanceof HTMLLabelElement && element.control ? element.control : element;
        const what = describe(field);
        if (field.matches(':disabled, [readonly]')) return { problem: `${what} is disabled.` };
        if (field instanceof HTMLSelectElement) {
            const option = [...field.options].find((entry) => squash(entry.textContent) === squash(value) || entry.value === value);
            if (!option) return { problem: `${what} does not have this option. There are: ${[...field.options].map((entry) => plain(entry.textContent)).slice(0, 40).join(', ')}` };
            field.value = option.value;
            change(field);
            return { what, isDone: true };
        }
        if (field instanceof HTMLInputElement && /^(date|time|month|week|datetime-local|range)$/.test(field.type)) {
            field.value = value;
            change(field);
            return field.value === value ? { what, isDone: true } : { problem: `${what} does not accept “${value}”, expected is the form of type="${field.type}".` };
        }
        if (!isTyped(field) && !(field as HTMLElement).isContentEditable) return { problem: `Nothing can be written in ${what}.` };
        await bringIntoView(field);
        (field as HTMLElement).focus({ preventScroll: true });
        if (isTyped(field)) {
            if (isAdded && field.type !== 'number' && field.type !== 'email') field.setSelectionRange(field.value.length, field.value.length);
            else if (!isAdded) field.select();
        } else {
            const range = document.createRange();
            range.selectNodeContents(field);
            if (isAdded) range.collapse(false);
            getSelection()?.removeAllRanges();
            getSelection()?.addRange(range);
        }
        return { what, isDone: false };
    };
    // Through the DevTools protocol text lands in the part of the app that has the keyboard, which is the terminal.
    const insert = (value: string) => {
        document.execCommand(value ? 'insertText' : 'delete', false, value);
        return {};
    };
    const typed = () => {
        const element = focused();
        return element ? { what: describe(element), value: valueOf(element) } : {};
    };

    const area = async (target: Target) => {
        const { element, count } = await find(target, 4000);
        if (!element) return missing({ count });
        await bringIntoView(element);
        return { ...visibleRect(element), what: describe(element) };
    };
    const scrollTo = async (target: Target | null, edge: 'top' | 'bottom' | null) => {
        if (target) {
            const { element, count } = await find(target, 4000);
            if (!element) return missing({ count });
            element.scrollIntoView({ block: 'center', behavior: 'instant' });
            await settle(element);
        } else if (edge) scroll({ top: edge === 'top' ? 0 : document.documentElement.scrollHeight, behavior: 'instant' });
        return position();
    };
    const position = async () => {
        await settle(document.body);
        return { top: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight, width: innerWidth };
    };

    const stateOf = (element: Element) =>
        [
            element.matches(':disabled, [aria-disabled="true"]') ? 'disabled' : '',
            element.matches(':checked, [aria-checked="true"], [aria-selected="true"], [aria-pressed="true"], [data-selected="true"]') && !(element instanceof HTMLOptionElement) ? 'on' : '',
            element.getAttribute('aria-expanded') === 'true' ? 'open' : '',
            element.getAttribute('aria-invalid') === 'true' ? 'invalid' : '',
        ].filter(Boolean).join(', ');
    const read = async (target: Target | null) => {
        const { element, count } = target ? await find(target, 4000) : { element: document.body, count: 1 };
        if (!element) return missing({ count });
        const inside = [element, ...everything(element)].filter(isShown);
        const list = (selector: string, line: (entry: Element) => string) => [...new Set(inside.filter((entry) => entry.matches(selector)).map(line))].filter(Boolean).slice(0, 120);
        const withState = (entry: Element, text: string) => (text ? `${text}${stateOf(entry) ? ` (${stateOf(entry)})` : ''}` : '');
        return {
            title: document.title,
            text: (element as HTMLElement).innerText.replace(/\n{3,}/g, '\n\n').slice(0, 12_000),
            links: list('a[href]', (entry) => (nameOf(entry) ? `${nameOf(entry)} → ${(entry as HTMLAnchorElement).getAttribute('href')?.slice(0, 200)}` : '')),
            buttons: list('button, summary, input[type="submit"], input[type="button"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"]', (entry) => withState(entry, nameOf(entry) || (entry.id ? `unnamed #${entry.id}` : 'unnamed'))),
            fields: list('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, textarea, [contenteditable="true"]', (entry) => withState(entry, `${nameOf(entry) || (entry as HTMLInputElement).name || entry.id || 'unnamed'} [${entry instanceof HTMLInputElement ? entry.type : entry.tagName.toLowerCase()}]${valueOf(entry) ? ` = “${valueOf(entry)}”` : ''}`)),
        };
    };
    return { mark, clear, aim, isHovered, prepareTyping, insert, typed, area, scrollTo, position, read };
}

export type Kit = ReturnType<typeof install>;

/** A call as source text. Input only goes in as JSON, and only if the same page is still open. */
export function kitCall<K extends keyof Kit>(origin: string, name: K, ...input: Parameters<Kit[K]>): string {
    return `(async () => {
        if (location.origin !== ${JSON.stringify(origin)}) return { problem: 'The page has just changed.' };
        globalThis.workspaceKit ??= (${install.toString()})();
        try { return await globalThis.workspaceKit[${JSON.stringify(name)}](...${JSON.stringify(input)}); }
        catch (error) { return { problem: error instanceof DOMException && error.name === 'SyntaxError' ? 'The selector is invalid.' : String(error).slice(0, 300) }; }
    })()`;
}
