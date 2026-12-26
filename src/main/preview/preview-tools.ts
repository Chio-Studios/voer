import type { PreviewScheme, PreviewWidth } from '../../shared/types.ts';
import type { MarkWish, Target } from './preview-kit.ts';
import type { PreviewControl } from './preview-control.ts';
import { KEY_NAMES } from './preview-keys.ts';
import type { PagePicture } from './preview-page.ts';
import { type Fields, isFields } from '../lib/fields.ts';

export type Content = { type: 'text'; text: string } | ({ type: 'image' } & PagePicture);

const MAX_MARKS = 20;
const text = (description: string) => ({ type: 'string', description });
const choice = (description: string, values: string[]) => ({ type: 'string', enum: values, description });
const PLACE = {
    selector: text('CSS selector of the spot'),
    text: text('Visible text or label of the spot, instead of or in addition to selector'),
    number: { type: 'integer', minimum: 1, description: 'Which match, if there are several. Default: 1' },
};
const ACCEPT = { type: 'boolean', description: 'true confirms a question from the page (confirm). Default: cancel' };
const READS = { readOnlyHint: true, openWorldHint: false };
const MOVES = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const ACTS = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

export const PREVIEW_INSTRUCTIONS =
    'Check and show pages from this computer in this preview and not in Chrome: read_preview reads, capture_preview takes a picture, click_preview, type_preview, scroll_preview and hover_preview use it like a human, resize_preview switches to phone, scheme_preview to light or dark, read_console lists messages. Always call show_preview with the exact address first. When the person should look at or approve something, show them the spots with mark_preview.';

export const PREVIEW_TOOLS = [
    {
        name: 'mark_preview',
        description: 'Frames spots on the shown page, with a number and a short text, and scrolls to the first. Replaces the previous marks. The answer says for each spot whether it was found.',
        inputSchema: { type: 'object', properties: { marks: { type: 'array', minItems: 1, maxItems: MAX_MARKS, items: { type: 'object', properties: { ...PLACE, label: text('What the person should check there, a few words') }, required: ['label'] } } }, required: ['marks'] },
        annotations: READS,
    },
    { name: 'clear_marks', description: 'Removes all marks from the page.', inputSchema: { type: 'object', properties: {} }, annotations: READS },
    { name: 'capture_preview', description: 'Picture of the visible part of the page in the preview, with marks. With selector or text only that spot.', inputSchema: { type: 'object', properties: PLACE }, annotations: READS },
    { name: 'read_preview', description: 'Reads the page in the preview: address, visible text, buttons, fields and links. With selector or text only that part.', inputSchema: { type: 'object', properties: PLACE }, annotations: READS },
    { name: 'click_preview', description: 'Clicks on the page in the preview, as with the mouse. Waits until the spot is there, and afterwards until a new page has loaded.', inputSchema: { type: 'object', properties: { ...PLACE, accept: ACCEPT } }, annotations: ACTS },
    {
        name: 'type_preview',
        description: 'Writes into a field of the page in the preview, selects in dropdowns or presses a key. Without a spot, whatever is currently selected applies.',
        inputSchema: { type: 'object', properties: { ...PLACE, value: text('What the field should contain, replaces its content. For dates 2026-12-24, for dropdowns the text of the option'), append: { type: 'boolean', description: 'true appends instead of replacing' }, key: choice('Key, pressed after the text', KEY_NAMES), accept: ACCEPT } },
        annotations: ACTS,
    },
    { name: 'scroll_preview', description: 'Scrolls the page in the preview to a spot or a bit further.', inputSchema: { type: 'object', properties: { ...PLACE, direction: choice('Without a spot: where to', ['up', 'down', 'top', 'bottom']) } }, annotations: MOVES },
    { name: 'hover_preview', description: 'Puts the mouse on a spot of the page in the preview, for example for tooltips.', inputSchema: { type: 'object', properties: PLACE }, annotations: MOVES },
    { name: 'resize_preview', description: 'Switches the preview between full width and phone.', inputSchema: { type: 'object', properties: { width: choice('Width', ['full', 'phone']) }, required: ['width'] }, annotations: MOVES },
    { name: 'scheme_preview', description: 'Reports light or dark to the page in the preview (prefers-color-scheme).', inputSchema: { type: 'object', properties: { scheme: choice('system uses the macOS setting again', ['light', 'dark', 'system']) }, required: ['scheme'] }, annotations: MOVES },
    { name: 'read_console', description: 'What the page in the preview has written to its browser console since loading, including errors.', inputSchema: { type: 'object', properties: { filter: text('Only lines containing this, for example [error]') } }, annotations: READS },
];

const NAMES = new Set(PREVIEW_TOOLS.map(({ name }) => name));
export const isPreviewTool = (name: string) => NAMES.has(name);

const word = (value: unknown, limit: number) => (typeof value === 'string' ? value.trim().slice(0, limit) : '');

function targetOf(input: Fields): Target | null {
    const [selector, shown] = [word(input.selector, 1000), word(input.text, 500)];
    if (!selector && !shown) return null;
    const number = Number(input.number);
    return { ...(selector ? { selector } : {}), ...(shown ? { text: shown } : {}), ...(Number.isInteger(number) && number > 0 ? { number } : {}) };
}

function neededTarget(input: Fields): Target {
    const target = targetOf(input);
    if (!target) throw new Error('The spot is missing: selector or text.');
    return target;
}

function wishesOf(input: Fields): MarkWish[] {
    const marks = Array.isArray(input.marks) ? input.marks.filter(isFields) : [];
    if (marks.length === 0) throw new Error('marks is missing, a list of selector or text and label.');
    if (marks.length > MAX_MARKS) throw new Error(`At most ${MAX_MARKS} spots at once.`);
    return marks.map((mark) => ({ ...neededTarget(mark), label: word(mark.label, 90) }));
}

function oneOf<T extends string>(value: unknown, known: readonly T[]): T {
    const found = known.find((entry) => entry === value);
    if (!found) throw new Error(`Expected is one of these: ${known.join(', ')}.`);
    return found;
}

export async function callPreviewTool(control: PreviewControl, terminalId: string, name: string, input: Fields): Promise<Content[]> {
    if (name === 'capture_preview') {
        const { text: about, picture } = await control.capture(terminalId, targetOf(input));
        return [{ type: 'text', text: about }, { type: 'image', ...picture }];
    }
    return [{ type: 'text', text: await answerInText(control, terminalId, name, input) }];
}

function answerInText(control: PreviewControl, terminalId: string, name: string, input: Fields): Promise<string> {
    const isAccepted = input.accept === true;
    if (name === 'mark_preview') return control.mark(terminalId, wishesOf(input));
    if (name === 'clear_marks') return control.clear(terminalId);
    if (name === 'read_preview') return control.read(terminalId, targetOf(input));
    if (name === 'click_preview') return control.click(terminalId, neededTarget(input), isAccepted);
    if (name === 'hover_preview') return control.hover(terminalId, neededTarget(input));
    if (name === 'type_preview') return control.type(terminalId, targetOf(input), { value: typeof input.value === 'string' ? input.value.slice(0, 20_000) : undefined, key: word(input.key, 20), isAdded: input.append === true, isAccepted });
    if (name === 'scroll_preview') return control.scroll(terminalId, targetOf(input), word(input.direction, 10));
    if (name === 'resize_preview') return control.resize(terminalId, oneOf<PreviewWidth>(input.width, ['full', 'phone']));
    if (name === 'scheme_preview') return control.scheme(terminalId, oneOf<PreviewScheme>(input.scheme, ['light', 'dark', 'system']));
    return control.log(terminalId, word(input.filter, 200));
}
