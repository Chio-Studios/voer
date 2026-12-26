export interface Simulator {
    udid: string;
    name: string;
    /** For example “iOS 27.2”. */
    system: string;
    state: 'on' | 'off' | 'changing';
}

export interface SimulatorApp {
    id: string;
    name: string;
}

/** Values in points, the way the device is currently held. */
export interface ScreenSize {
    width: number;
    height: number;
    /** By how many degrees the device is rotated; the image stream always stays upright. */
    rotation: number;
}

export type SimulatorInput =
    | { kind: 'tap' | 'down' | 'move' | 'up'; x: number; y: number }
    | { kind: 'swipe'; x: number; y: number; toX: number; toY: number }
    | { kind: 'text'; text: string }
    | { kind: 'key'; key: SimulatorKey }
    | { kind: 'button'; button: 'home' | 'lock' }
    | { kind: 'rotate' };

/** Keys that write no character, with their HID number. */
export const SIMULATOR_KEYS = { Enter: 40, Escape: 41, Backspace: 42, Tab: 43, Delete: 76, ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82 } as const;
export type SimulatorKey = keyof typeof SIMULATOR_KEYS;

const SCHEME = 'simulator://';
/** In the preview a simulator stands like a page, only with its own kind of address. */
export const simulatorUrl = (udid: string) => `${SCHEME}${udid}`;
export const udidOf = (url: string): string | undefined => (url.startsWith(SCHEME) ? url.slice(SCHEME.length) : undefined);
