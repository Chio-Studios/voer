export type System = 'mac' | 'windows';

/** What only exists on some systems. The interface leaves out what is missing instead of showing an error. */
export interface Features {
    /** The iOS simulator and `axe`. */
    simulator: boolean;
    /** The focus of the system, switched through a shortcut. */
    systemFocus: boolean;
    /** Another icon while the app is running. */
    appIcon: boolean;
    /** Swapping the app for a new version. */
    updates: boolean;
    /** The person's own status line in addition to the bar. */
    ownStatusLine: boolean;
    /** Projects are often on another drive than the home folder. */
    drives: boolean;
}

const FEATURES: Record<System, Features> = {
    mac: { simulator: true, systemFocus: true, appIcon: true, updates: true, ownStatusLine: true, drives: false },
    windows: { simulator: false, systemFocus: false, appIcon: false, updates: false, ownStatusLine: false, drives: true },
};

export const systemOf = (name: string): System => (name === 'win32' ? 'windows' : 'mac');

/** The interface runs without `process`, there the bridge says it. */
const found = (): System => (typeof window === 'object' && 'workspace' in window ? window.workspace.system : systemOf(process.platform));

let chosen: System | undefined;

export const system = (): System => (chosen ??= found());
export const features = (): Features => FEATURES[system()];

/** Only for tests. */
export const pretendSystem = (next: System | undefined) => (chosen = next);
