import { join } from 'node:path';
import { app, type BrowserWindow, type BrowserWindowConstructorOptions, nativeTheme } from 'electron';
import { system } from '../../shared/platform.ts';
import { themeSet, WINDOW_COLORS, type Theme } from '../../shared/themes.ts';

const BUTTONS = { x: 16, y: 20 };
const BUTTON_SIZE = 14;
const START_HEIGHT = 40;

const colorOf = (theme: Theme) => WINDOW_COLORS[themeSet(theme, nativeTheme.shouldUseDarkColors)];
const isLight = (color: string) => Number.parseInt(color.slice(1, 3), 16) > 128;
/** Windows draws its buttons itself, in the colors of the bar behind them. */
const buttonColors = (theme: Theme) => ({ color: colorOf(theme), symbolColor: isLight(colorOf(theme)) ? '#3a3f47' : '#c8ccd2' });

/** Our own bar instead of one from the system, with its buttons: left on the Mac, right on Windows. */
export function frameOptions(theme: Theme): BrowserWindowConstructorOptions {
    const backgroundColor = colorOf(theme);
    if (system() === 'windows') return { backgroundColor, titleBarStyle: 'hidden', titleBarOverlay: { ...buttonColors(theme), height: START_HEIGHT }, icon: join(import.meta.dirname, '../icons/mask.png') };
    return { backgroundColor, titleBarStyle: 'hiddenInset', trafficLightPosition: BUTTONS };
}

/** `barHeight` in points of the window. */
export function centerButtons(window: BrowserWindow | undefined, barHeight: number, theme: Theme): void {
    if (system() === 'windows') window?.setTitleBarOverlay({ ...buttonColors(theme), height: Math.max(28, Math.min(80, Math.round(barHeight))) });
    else window?.setWindowButtonPosition({ x: BUTTONS.x, y: Math.max(4, Math.min(60, Math.round((barHeight - BUTTON_SIZE) / 2))) });
}

/** On Windows the buttons don't follow the colors of the page by themselves. */
export function paintButtons(windows: BrowserWindow[], theme: Theme): void {
    if (system() === 'windows') for (const window of windows) window.setTitleBarOverlay(buttonColors(theme));
}

/** Without it Windows shows no notifications and puts the app under “Electron” in the taskbar. */
export function introduceApp(): void {
    if (system() === 'windows') app.setAppUserModelId('de.chio-studios.voer');
}
