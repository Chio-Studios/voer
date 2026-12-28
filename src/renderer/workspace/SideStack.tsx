import type { ReactNode } from 'react';
import type { DetachableKind } from '../../shared/types.ts';

/** From here on diff and preview have room next to each other, below that they share a column. */
export const BOTH = 2200;
export const STEPS_BESIDE_TWO = 1150;
export const STEPS_BESIDE_ONE = 820;

/** Diff and preview in one column, switched in the bar at the bottom. Both stay alive, otherwise the page would be new after every switch. */
export function SideStack({ kinds, side, children }: { kinds: DetachableKind[]; side: DetachableKind; children: (kind: DetachableKind) => ReactNode }) {
    return (
        <div className="stack">
            {kinds.map((kind) => (
                <div key={kind} hidden={kind !== side}>
                    {children(kind)}
                </div>
            ))}
        </div>
    );
}
