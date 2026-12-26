/** `live`: a push deploys. `safe`: it does not. `never`: the app never pushes this repo. */
export type PushRule = 'live' | 'safe' | 'never';

export interface PushBranch {
    name: string;
    /** The commit it is about. Exactly that one is pushed. */
    head: string;
    /** Commits that are on no server. */
    commits: number;
    lastCommitAt: number;
    /** It does not exist on GitHub yet. */
    isNew: boolean;
    /** Commits on GitHub that are missing here, as of the last fetch. */
    behind: number;
    /** `yes` is certain, `maybe` a well-founded suspicion. */
    live: 'yes' | 'maybe' | 'no';
    /** How the app recognizes it, for example the name of the workflow. */
    liveSign: string;
}

/** A project with commits that are only on this Mac. */
export interface PushProject {
    path: string;
    name: string;
    /** `owner/repo` */
    repo: string;
    /** Files that are not committed and stay here. */
    changed: number;
    branches: PushBranch[];
    /** All branches together, shared commits count once. */
    commits: number;
    /** Why it does not work at all, otherwise empty. */
    blocked: '' | 'rule' | 'remote';
    /** No write access is known, for example with other people's repos. */
    isForeign: boolean;
    /** The project runs a program of its own before every push (`pre-push`). */
    hasOwnCheck: boolean;
}

export interface PushWish {
    branch: string;
    head: string;
    /** The person knows that something goes live with it. */
    isLiveAccepted: boolean;
}

export interface PushResult {
    branch: string;
    /** Empty if it worked. */
    error: string;
}

/** Rules apply to a repo (`owner/repo`) or a branch in it (`owner/repo:main`). */
export const ruleOf = (rules: Record<string, PushRule>, repo: string, branch: string): PushRule | undefined => rules[`${repo}:${branch}`] ?? rules[repo];
