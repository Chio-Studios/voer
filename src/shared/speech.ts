export type Language = 'de' | 'en';
/** `auto` follows the language of the Mac. */
export type LanguageChoice = 'auto' | Language;
export const LANGUAGE_CHOICES: LanguageChoice[] = ['auto', 'de', 'en'];

export interface Speech {
    language: Language;
    /** Notation for date, time and numbers, for example `en-GB`. */
    locale: string;
}

export const GERMAN: Speech = { language: 'de', locale: 'de-DE' };

/** `preferred` are the languages of the Mac, the most important first. */
export function pickSpeech(choice: LanguageChoice, preferred: readonly string[]): Speech {
    const language = choice === 'auto' ? (/^de\b/i.test(preferred[0] ?? '') ? 'de' : 'en') : choice;
    if (language === 'de') return GERMAN;
    const own = preferred.find((entry) => /^en-[A-Z]{2}$/.test(entry));
    return { language, locale: own ?? 'en-GB' };
}
