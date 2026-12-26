import { t } from '../texts/index.ts';

/** An image or draft that Claude shows in the preview. */
export interface ShownImage {
    title: string;
    path: string;
}

const SCHEME = 'bilder://';
/** In the preview a selection stands like a page, only with its own kind of address. */
export const imagesUrl = (id: string) => `${SCHEME}${id}`;
export const isImagesUrl = (url: string) => url.startsWith(SCHEME);

/** What is in the input after a click; behind it there is room for a remark. */
export function choiceText(title: string, images: ShownImage[], index: number, isChoice: boolean): string {
    if (images.length === 1) return t.lib.about(title);
    if (!isChoice) return t.lib.about(`${title}, ${images[index]?.title ?? ''}`);
    return t.lib.forIPickVariant(title, index + 1, images[index]?.title ?? '');
}
