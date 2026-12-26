/** Keys Claude can press on a page: Electron's name and the character they write. */
export const KEYS = {
    Enter: ['Enter', '\r'],
    Escape: ['Escape', ''],
    Tab: ['Tab', ''],
    Backspace: ['Backspace', ''],
    Delete: ['Delete', ''],
    ArrowUp: ['Up', ''],
    ArrowDown: ['Down', ''],
    ArrowLeft: ['Left', ''],
    ArrowRight: ['Right', ''],
    Home: ['Home', ''],
    End: ['End', ''],
    PageUp: ['PageUp', ''],
    PageDown: ['PageDown', ''],
    Space: ['Space', ' '],
} as const;

export type KeyName = keyof typeof KEYS;
export const KEY_NAMES = Object.keys(KEYS) as KeyName[];
