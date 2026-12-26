import type { View } from '../../shared/types.ts';

const LONGEST = 20;

const isSame = (a: View, b: View) => a.kind === b.kind && a.id === b.id;

/** Projects, notes, documents and tasks. In sessions Esc belongs to Claude Code. */
export const isPlace = ({ kind }: View) => kind !== 'terminal' && kind !== 'session';

/** The way to the next view. If it leads to where one already was, it ends there instead of running in circles. */
export function nextTrail(trail: View[], current: View | null, next: View): View[] {
    if (!current || !isPlace(next)) return [];
    if (isSame(current, next)) return trail;
    const seen = trail.findIndex((view) => isSame(view, next));
    return seen >= 0 ? trail.slice(0, seen) : [...trail, current].slice(-LONGEST);
}
