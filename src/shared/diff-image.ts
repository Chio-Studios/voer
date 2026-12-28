/** The version before the change or the one after it. */
export type ImageSide = 'before' | 'after';

/** `failed`: may work the next time. `lfs`: only its placeholder is there. `other`: broken, or not a picture the app can show. `old`: the device it is on cannot send pictures yet. */
export type NoImage = 'lfs' | 'large' | 'other' | 'old' | 'failed';

/** There is nothing to see on any side, so a note stands there instead. */
export type Unshown = Extract<NoImage, 'other' | 'old'>;

/** A picture from the diff as a `data:` address, or why there is none. */
export type DiffImage = { url: string; size: number } | { reason: NoImage; size: number };

const PICTURES = /\.(?:png|jpe?g|webp|gif|avif|svg|ico)$/i;
export const isPicture = (path: string) => PICTURES.test(path);
/** Is text as well, so its lines can be compared too. */
export const isSvg = (path: string) => /\.svg$/i.test(path);
