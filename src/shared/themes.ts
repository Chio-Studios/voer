/** The looks to choose from. `plain` has a light and a dark set and follows macOS. */
export const THEMES = ['oblivion', 'elite', 'nasa', 'nordic', 'plain', 'blueprint', 'dusk'] as const;
export type Theme = (typeof THEMES)[number];
/** What stands on the document, one set of colors each in tokens.css and themes.css. */
export type ThemeSet = Exclude<Theme, 'plain'> | 'plain-light' | 'plain-dark';

export const isTheme = (value: unknown): value is Theme => THEMES.some((theme) => theme === value);

export const themeSet = (theme: Theme, isDark: boolean): ThemeSet => (theme === 'plain' ? (isDark ? 'plain-dark' : 'plain-light') : theme);

/** All sets of a look, for the small preview in the settings. */
export const setsOf = (theme: Theme): ThemeSet[] => (theme === 'plain' ? ['plain-light', 'plain-dark'] : [theme]);

/** `--bg` of every set, so that a new window does not flash in another color before the page is there. */
export const WINDOW_COLORS: Record<ThemeSet, string> = {
    oblivion: '#030508',
    elite: '#050403',
    nasa: '#07080a',
    nordic: '#10171e',
    'plain-light': '#f3f4f6',
    'plain-dark': '#15171b',
    blueprint: '#0e3270',
    dusk: '#221626',
};

/** The first three keep the terminal colors exactly as programs send them, the others raise text that is too faint. */
export const terminalContrast = (set: ThemeSet): number => (set === 'oblivion' || set === 'elite' || set === 'nasa' ? 1 : 4.5);
