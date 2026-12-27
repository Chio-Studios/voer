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

/** The same table with every text spelled for Windows, read on access like the others. */
export function windowsTable<T extends object>(texts: T, language: Language): T {
    const areas = texts as unknown as Table;
    const spelled = Object.fromEntries(
        Object.keys(areas).map((area) => {
            const other = OTHER[language][area] ?? {};
            const handler: ProxyHandler<Record<string, unknown>> = {
                get: (table, name) => {
                    const value: unknown = Reflect.get(table, name);
                    const instead = typeof name === 'string' ? other[name] : undefined;
                    if (typeof value === 'string') return instead ?? forWindows(value, language);
                    if (typeof value !== 'function') return value;
                    return (...args: unknown[]) => instead ?? forWindows(String(Reflect.apply(value, undefined, args)), language);
                },
            };
            return [area, new Proxy(areas[area] ?? {}, handler)];
        }),
    );
    return spelled as unknown as T;
}

/** A shortcut as it is written on this system: `⌘K` on the Mac, `Strg+K` on Windows. */
export const spellKeys = (keys: string, language: Language) => (system() === 'windows' ? forWindows(keys, language) : keys);
