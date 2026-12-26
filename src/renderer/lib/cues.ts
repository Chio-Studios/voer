import type { Cue } from '../vendor/helios-audio.js';
import type { AppState } from './store.ts';

export type Places = Pick<AppState, 'view' | 'beside' | 'trail' | 'overlay' | 'isMasterOpen' | 'isGitHubOpen' | 'arePadsOpen'>;

const openParts = ({ beside, overlay, isMasterOpen, isGitHubOpen, arePadsOpen }: Places) => [beside, overlay, isMasterOpen, isGitHubOpen, arePadsOpen].filter(Boolean).length;

/** Which sound belongs to a change of what is on the screen. */
export function cueFor(before: Places, now: Places): Cue | undefined {
    if (before.view && now.view && before.view.id !== now.view.id) return now.trail.length < before.trail.length ? 'navBack' : now.trail.length > before.trail.length ? 'navForward' : 'navSwitch';
    if (!before.view !== !now.view) return now.view ? 'open' : 'close';
    const change = openParts(now) - openParts(before);
    if (change !== 0) return change > 0 ? 'open' : 'close';
    return before.overlay !== now.overlay ? 'navSwitch' : undefined;
}
