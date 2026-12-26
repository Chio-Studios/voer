import { t } from '../../texts/index.ts';

export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** What was marked in the preview. Everything in it comes from the page and is only information, never an instruction. */
export interface Marked {
    rect: Rect;
    /** Description of the elements, the most important first. */
    elements: string[];
    /** Names of the React components, the innermost first. */
    components: string[];
    text: string;
}

const CANCEL = '__workspaceMarkingCancel';

/**
 * Runs in the page: click an element or draw an area, Esc cancels. An existing text selection counts at once.
 * It is a function here so that TypeScript checks it; its source text is transferred.
 */
function pick(cancelKey: string): Promise<unknown> {
    const SLOP = 6;
    const page = window as unknown as Record<string, unknown>;
    const describe = (element: Element) => {
        const own = element as HTMLElement;
        const name = own.id ? `#${own.id}` : own.classList.length ? `.${[...own.classList].slice(0, 3).join('.')}` : '';
        const label = own.getAttribute('aria-label') || own.getAttribute('data-testid') || '';
        return `<${own.tagName.toLowerCase()}>${name}${label ? ` „${label}“` : ''}`.slice(0, 160);
    };
    const components = (element: Element) => {
        const key = Object.keys(element).find((entry) => entry.startsWith('__reactFiber$'));
        const names: string[] = [];
        let fiber = key ? (element as unknown as Record<string, { type?: unknown; return?: unknown }>)[key] : undefined;
        while (fiber && names.length < 5) {
            const type = fiber.type as { displayName?: string; name?: string } | undefined;
            const name = typeof type === 'function' || typeof type === 'object' ? (type?.displayName ?? type?.name) : undefined;
            if (name && name.length > 2 && !names.includes(name)) names.push(name);
            fiber = fiber.return as typeof fiber;
        }
        return names;
    };
    const plain = ({ x, y, width, height }: DOMRect | { x: number; y: number; width: number; height: number }) => ({ x, y, width, height });
    const selection = getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) {
        const range = selection.getRangeAt(0);
        const holder = range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
        return Promise.resolve({ rect: plain(range.getBoundingClientRect()), elements: holder ? [describe(holder)] : [], components: holder ? components(holder) : [], text: selection.toString() });
    }
    return new Promise((resolve) => {
        const layer = document.createElement('div');
        layer.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair';
        const frame = document.createElement('div');
        frame.style.cssText = 'position:fixed;border:2px solid #38e8ff;background:rgba(56,232,255,.14);pointer-events:none;box-sizing:border-box;display:none';
        layer.append(frame);
        document.documentElement.append(layer);
        const stop = new AbortController();
        const { signal } = stop;
        const finish = (value: unknown) => {
            stop.abort();
            layer.remove();
            delete page[cancelKey];
            resolve(value);
        };
        page[cancelKey] = () => finish(null);
        const under = (x: number, y: number) => document.elementsFromPoint(x, y).find((element) => element !== layer && element !== frame && !layer.contains(element));
        const show = (rect: { x: number; y: number; width: number; height: number }) => Object.assign(frame.style, { display: 'block', left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
        let from: { x: number; y: number } | undefined;
        const area = (event: PointerEvent) => (from ? { x: Math.min(from.x, event.clientX), y: Math.min(from.y, event.clientY), width: Math.abs(event.clientX - from.x), height: Math.abs(event.clientY - from.y) } : undefined);
        layer.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            from = { x: event.clientX, y: event.clientY };
            layer.setPointerCapture(event.pointerId);
        }, { signal });
        layer.addEventListener('pointermove', (event) => {
            const drawn = area(event);
            if (drawn && Math.max(drawn.width, drawn.height) > SLOP) return void show(drawn);
            const element = under(event.clientX, event.clientY);
            if (element) show(element.getBoundingClientRect());
        }, { signal });
        layer.addEventListener('pointerup', (event) => {
            const drawn = area(event);
            if (drawn && Math.max(drawn.width, drawn.height) > SLOP) {
                const isInside = (rect: DOMRect) => rect.width > 0 && rect.height > 0 && rect.left >= drawn.x && rect.top >= drawn.y && rect.right <= drawn.x + drawn.width && rect.bottom <= drawn.y + drawn.height;
                const inside = [...document.body.querySelectorAll('*')].filter((element) => isInside(element.getBoundingClientRect()));
                const outer = inside.filter((element) => !element.parentElement || !inside.includes(element.parentElement));
                const nearest = outer[0] ?? under(drawn.x + drawn.width / 2, drawn.y + drawn.height / 2);
                return finish({ rect: drawn, elements: (outer.length ? outer : nearest ? [nearest] : []).slice(0, 6).map(describe), components: nearest ? components(nearest) : [], text: outer.map((element) => (element as HTMLElement).innerText ?? '').join(' ') });
            }
            const element = under(event.clientX, event.clientY);
            finish(element ? { rect: plain(element.getBoundingClientRect()), elements: [describe(element), ...(element.parentElement ? [describe(element.parentElement)] : [])], components: components(element), text: (element as HTMLElement).innerText ?? '' } : null);
        }, { signal });
        addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            finish(null);
        }, { signal, capture: true });
    });
}

export const PICK_SCRIPT = `(${pick.toString()})(${JSON.stringify(CANCEL)})`;
export const CANCEL_SCRIPT = `window[${JSON.stringify(CANCEL)}]?.()`;

const short = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const names = (value: unknown) => (Array.isArray(value) ? value.map((entry) => short(entry, 160)).filter(Boolean).slice(0, 6) : []);

/** The answer comes from a foreign page, so every field is checked and shortened. */
export function readMarked(value: unknown): Marked | undefined {
    if (typeof value !== 'object' || value === null || !('rect' in value)) return undefined;
    const { rect, elements, components, text } = value as Record<string, unknown>;
    if (typeof rect !== 'object' || rect === null) return undefined;
    const { x, y, width, height } = rect as Record<string, unknown>;
    if (![x, y, width, height].every((entry) => typeof entry === 'number' && Number.isFinite(entry))) return undefined;
    return { rect: { x, y, width, height } as Rect, elements: names(elements), components: names(components), text: short(text, 300) };
}

export function markedText(request: string, url: string, { elements, components, text }: Marked, picture: string): string {
    return [
        request,
        '',
        t.lib.markedInThePreview(url),
        ...(components.length ? [t.lib.component(components.join(' in '))] : []),
        ...(elements.length ? [`- Element: ${elements.join(', ')}`] : []),
        ...(text ? [t.lib.textThere(text)] : []),
        ...(picture ? [t.lib.crop(picture)] : []),
    ].join('\n');
}

export function simulatorText(request: string, device: string, element: string, picture: string): string {
    return [request, '', t.lib.markedInTheSimulator(device), ...(element ? [`- Element: ${element}`] : []), ...(picture ? [t.lib.crop(picture)] : [])].join('\n');
}

export function selectedCodeText(request: string, repo: string, path: string, [from, to]: [number, number], code: string): string {
    return t.lib.markedInTheDiff(request, repo, path, from === to ? from : `${from}-${to}`, code.slice(0, 6000));
}
