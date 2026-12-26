import type { Snapshot } from '../../shared/types.ts';

/** Sessions and projects are on this Mac, without them there is nothing to find. */
const PATIENCE = 15_000;
/** GitHub depends on the network. */
const GITHUB_PATIENCE = 8000;
const LONGEST = 60_000;
/** The map needs a moment to lay out what has just arrived. */
export const SETTLE = 250;

export interface Waited {
    /** Only while the window is in front. When macOS asks for the keychain it is not, and the answer may take a while. */
    inFront: number;
    total: number;
}

/** Whether the beam may set off. */
export function mayLook({ ready, projectsAt, github }: Pick<Snapshot, 'ready' | 'projectsAt'> & { github: Pick<Snapshot['github'], 'updatedAt' | 'error'> }, { inFront, total }: Waited): boolean {
    if (total > LONGEST || inFront > PATIENCE) return true;
    const hasGitHub = github.updatedAt > 0 || github.error !== '';
    return ready && projectsAt > 0 && (hasGitHub || inFront > GITHUB_PATIENCE);
}
