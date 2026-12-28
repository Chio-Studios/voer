export type Side = 'left' | 'right';
export type Drawer = 'master' | 'github';

export const opposite = (side: Side): Side => (side === 'left' ? 'right' : 'left');

/** GitHub always opens opposite the master. So one side is enough to know both, and choosing one moves the other. */
export const gitHubSide = (masterSide: Side): Side => opposite(masterSide);
export const masterSideFor = (wantedGitHubSide: Side): Side => opposite(wantedGitHubSide);

/** The notepads give way to the master first, because someone types there, then to GitHub. */
export function padSide({ masterSide, isMasterOpen, isGitHubOpen }: { masterSide: Side; isMasterOpen: boolean; isGitHubOpen: boolean }): Side {
    if (isMasterOpen) return opposite(masterSide);
    return isGitHubOpen ? opposite(gitHubSide(masterSide)) : 'right';
}

const keyOf = (drawer: Drawer) => `${drawer}-pinned`;
/** Pinned, a drawer stands beside, otherwise it lies above everything. */
export const isPinned = (drawer: Drawer) => localStorage.getItem(keyOf(drawer)) === 'on';
export const setPinned = (drawer: Drawer, isOn: boolean) => localStorage.setItem(keyOf(drawer), isOn ? 'on' : 'off');
