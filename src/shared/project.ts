import type { GitHubTask } from './github.ts';
import type { OpenTerminal } from './types.ts';

/** `local` and `ahead`: commits that are on no server. `gone`: deleted on GitHub, usually after merging. */
export type BranchState = 'local' | 'ahead' | 'gone' | 'safe';

export interface ProjectBranch {
    name: string;
    state: BranchState;
    /** Commits the server does not have yet, as far as Git counts them. */
    ahead: number;
    lastCommitAt: number;
}

export interface BranchCount {
    total: number;
    /** Branches with commits that are only on this Mac. */
    unsaved: number;
}

/** The main folder or a worktree. */
export interface ProjectFolder {
    path: string;
    isMain: boolean;
    /** Why a worktree has to stay; empty if it can go without loss. */
    keep: string;
}

export interface ProjectDisk {
    folders: ProjectFolder[];
    /** Unsaved ones first, among them the newest. */
    branches: ProjectBranch[];
    commits: { sha: string; subject: string; at: number }[];
    docs: { name: string; path: string }[];
}

export interface WorktreeWish {
    project: string;
    name: string;
    /** Branch it starts from; empty means the main branch. */
    base: string;
    /** The issue it is about. */
    task?: GitHubTask;
    startsClaude: boolean;
}

export interface MadeWorktree {
    path: string;
    terminal?: OpenTerminal;
}
