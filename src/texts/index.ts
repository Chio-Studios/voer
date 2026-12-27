import { GERMAN, type Language, type Speech } from '../shared/speech.ts';
import { de } from './de/index.ts';
import { en } from './en/index.ts';
import { windowsTable } from './windows.ts';
import { system } from '../shared/platform.ts';

/** German sets the shape, a text missing elsewhere breaks the typecheck. */
type Texts = typeof de;

const TABLES: Record<Language, Texts> = system() === 'windows' ? { de: windowsTable(de, 'de'), en: windowsTable(en, 'en') } : { de, en };
let speech: Speech = GERMAN;

export function setSpeech(next: Speech): void {
    speech = next;
}

export const locale = () => speech.locale;
export const language = () => speech.language;

/** All texts in the chosen language, only read on access. In a constant outside a function the language from startup would stick. */
export const t: Texts = new Proxy(de, { get: (_texts, area) => Reflect.get(TABLES[speech.language], area) });

/** The same text in English, for everything Claude reads. */
export function inEnglish(say: () => string): string {
    const before = speech;
    speech = { language: 'en', locale: 'en-GB' };
    try {
        return say();
    } finally {
        speech = before;
    }
}

/** An error that reaches the person in their language and Claude in English. */
export class SpokenError extends Error {
    readonly english: string;

    constructor(say: () => string) {
        super(say());
        this.english = inEnglish(say);
    }
}
