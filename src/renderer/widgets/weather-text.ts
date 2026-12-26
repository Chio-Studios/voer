import { t } from '../../texts/index.ts';

/** Weather conditions by WMO, as Open-Meteo names them. */
export function weatherText(code: number): string {
    if (code === 0) return t.widgets.clear;
    if (code <= 2) return t.widgets.partlyCloudy;
    if (code === 3) return t.widgets.cloudy;
    if (code <= 48) return t.widgets.fog;
    if (code <= 57) return t.widgets.drizzle;
    if (code <= 67) return t.widgets.rain;
    if (code <= 77) return t.widgets.snow;
    if (code <= 82) return t.widgets.rainShowers;
    if (code <= 86) return t.widgets.snowShowers;
    return t.widgets.thunderstorm;
}

const CLOUD = 'M7 17a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 10.5a3.3 3.3 0 0 1-.5 6.5Z';

/** Lines of a glyph in a field of 24 by 24. */
export function weatherPath(code: number, isDay = true): string {
    const sun = 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.7 1.7M17.3 17.3L19 19M19 5l-1.7 1.7M6.7 17.3L5 19';
    if (code <= 1) return isDay ? sun : 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z';
    if (code <= 3) return CLOUD;
    if (code <= 48) return `${CLOUD}M5 20h14`;
    if (code <= 67 || (code >= 80 && code <= 82)) return `${CLOUD}M8.5 19.5l-1 2.5M12.5 19.5l-1 2.5M16.5 19.5l-1 2.5`;
    if (code <= 86) return `${CLOUD}M8 20.5h.1M12 21.5h.1M16 20.5h.1`;
    return `${CLOUD}M12.5 13l-2 4h3l-2 4.5`;
}
