import { windows as de } from './de/windows.ts';
import { windows as en } from './en/windows.ts';
import type { Language } from '../shared/speech.ts';
import { system } from '../shared/platform.ts';

type Table = Record<string, Record<string, unknown>>;

const OTHER = { de, en };

const KEY: Record<Language, string> = { de: 'Strg', en: 'Ctrl' };

/** The keys and the name of the computer as people on Windows know them. */
export function forWindows(text: string, language: Language): string {
    const key = KEY[language];
    return text
        .replace(/⌘⌥|⌥⌘/g, `${key}+Alt+`)
        .replace(/⌘ (?=Enter)/g, `${key}+`)
        .replace(/⌘(?=[^\s])/g, `${key}+`)
        .replaceAll('⌘', key)
        .replaceAll('⌥', 'Alt')
        .replace(/\bMac\b/g, 'PC')
        .replaceAll('macOS', 'Windows');
}

/** Texts in which both computers appear by name. */
const ABOUT_BOTH = new Set(['devices']);
/** From a range no text uses. */
const HELD = 0xe000;

/** Only our own words are spelled for Windows. A name, a path or a prompt that is put in stays as it was written. */
function spelledAround(say: (...args: unknown[]) => unknown, args: unknown[], language: Language): string {
    const held: string[] = [];
    const safe = args.map((entry) => (typeof entry === 'string' && forWindows(entry, language) !== entry ? String.fromCharCode(HELD + held.push(entry) - 1) : entry));
    const text = forWindows(String(say(...safe)), language);
    return held.reduce((current, entry, index) => current.replaceAll(String.fromCharCode(HELD + index), () => entry), text);
}

/** The same table with every text spelled for Windows, read on access like the others. */
export function windowsTable<T extends object>(texts: T, language: Language): T {
    const areas = texts as unknown as Table;
    const spelled = Object.fromEntries(
        Object.keys(areas).map((area) => {
            if (ABOUT_BOTH.has(area)) return [area, areas[area] ?? {}];
            const other = OTHER[language][area] ?? {};
            const handler: ProxyHandler<Record<string, unknown>> = {
                get: (table, name) => {
                    const value: unknown = Reflect.get(table, name);
                    const instead = typeof name === 'string' ? other[name] : undefined;
                    if (typeof value === 'string') return instead ?? forWindows(value, language);
                    if (typeof value !== 'function') return value;
                    return (...args: unknown[]) => instead ?? spelledAround((...given) => Reflect.apply(value, undefined, given), args, language);
                },
            };
            return [area, new Proxy(areas[area] ?? {}, handler)];
        }),
    );
    return spelled as unknown as T;
}

/** A shortcut as it is written on this system: `⌘K` on the Mac, `Strg+K` on Windows. */
export const spellKeys = (keys: string, language: Language) => (system() === 'windows' ? forWindows(keys, language) : keys);
