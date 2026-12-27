import { setState } from '../lib/store.ts';

export type SectionId = 'setup' | 'health' | 'version' | 'privacy' | 'general' | 'devices' | 'handoff' | 'day' | 'master' | 'look' | 'widgets' | 'sound' | 'hands' | 'keys' | 'about';

export const LAST_SECTION = 'settings-section';

export function openSettings(section: SectionId): void {
    localStorage.setItem(LAST_SECTION, section);
    setState({ overlay: 'settings' });
}
