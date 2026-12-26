import type { DetachableKind } from '../../shared/types.ts';

/** What was last in a session's preview. When switching it is sometimes torn down and should show the same page afterwards. */
export interface PreviewPlace {
    url: string;
    /** Time of the last page opened by Claude or a button; older ones don't open again. */
    shownAt: number;
    /** Simulators opened here. */
    simulators: string[];
    /** What was in front where diff and preview share the space. */
    side?: DetachableKind;
}

const places = new Map<string, PreviewPlace>();
const NOWHERE: PreviewPlace = { url: '', shownAt: 0, simulators: [] };

export const previewPlace = (key: string): PreviewPlace => places.get(key) ?? NOWHERE;
export const keepPreviewPlace = (key: string, patch: Partial<PreviewPlace>): void => void places.set(key, { ...previewPlace(key), ...patch });
