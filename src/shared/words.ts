import { locale } from '../texts/index.ts';

/** A date format in the chosen language. */
export function dateFormat(options: Intl.DateTimeFormatOptions): { format: (at: number | Date) => string } {
    const known = new Map<string, Intl.DateTimeFormat>();
    return {
        format: (at) => {
            const format = known.get(locale()) ?? new Intl.DateTimeFormat(locale(), options);
            known.set(locale(), format);
            return format.format(at);
        },
    };
}

export const decimal = (amount: number, most: number) => amount.toLocaleString(locale(), { maximumFractionDigits: most });

/** Order by the alphabet of the chosen language. */
export const byAlphabet = (a: string, b: string, options?: Intl.CollatorOptions) => a.localeCompare(b, locale(), options);
