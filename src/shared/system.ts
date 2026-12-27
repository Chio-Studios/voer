export interface LoadGroup {
    /** For example “Claude: Fix the cart” or “Docker”. */
    label: string;
    /** Share of the whole computer in percent. */
    cpu: number;
    /** Approximate: shared memory counts with every process. */
    memory: number;
}

export interface Disk {
    /** The letter on Windows, `D:`. Empty if there is only one to show. */
    name: string;
    free: number;
    total: number;
}

export interface SystemLoad {
    /** Percent across all cores. */
    cpu: number;
    memoryUsed: number;
    memoryTotal: number;
    swapUsed: number;
    /** Never empty. The first one is where the start folder is. */
    disks: [Disk, ...Disk[]];
    groups: LoadGroup[];
}

export interface CleanupItem {
    id: string;
    title: string;
    /** What it is and how it comes back. */
    note: string;
    /** Bytes; 0 if the size can't be determined beforehand. */
    size: number;
    /** A finished worktree; its content is already in the main branch. */
    isWorktree?: boolean;
    /** Why it does not work right now, for example because the dev server is running. */
    blocked?: string;
}
