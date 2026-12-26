/** Color as `#rrggbb`, as on GitHub. */
export interface GitHubLabel {
    name: string;
    color: string;
}

export type Checks = 'ok' | 'failed' | 'running' | 'none';

export interface GitHubPull {
    repo: string;
    number: number;
    title: string;
    url: string;
    branch: string;
    author: string;
    isDraft: boolean;
    checks: Checks;
    checkCount: { green: number; all: number };
    review: 'approved' | 'changes' | 'open';
    /** Comment threads nobody has resolved yet. */
    openThreads: number;
    isMine: boolean;
    /** Someone is waiting for your review. */
    wantsReview: boolean;
    /** Can't be merged as it is. */
    hasConflict: boolean;
    labels: GitHubLabel[];
    comments: number;
    additions: number;
    deletions: number;
    files: number;
    createdAt: number;
    updatedAt: number;
}

export interface GitHubIssue {
    repo: string;
    number: number;
    title: string;
    url: string;
    labels: GitHubLabel[];
    author: string;
    milestone: string;
    comments: number;
    createdAt: number;
    isMine: boolean;
    updatedAt: number;
}

export interface GitHubBoard {
    id: string;
    owner: string;
    title: string;
    url: string;
    amount: number;
}

/** A run of GitHub Actions. */
export interface GitHubBuild {
    repo: string;
    id: number;
    /** Name of the workflow. */
    name: string;
    title: string;
    branch: string;
    state: 'running' | 'ok' | 'failed' | 'cancelled';
    startedAt: number;
    updatedAt: number;
    url: string;
}

export interface GitHubDeploy {
    repo: string;
    kind: 'deploy' | 'release';
    /** Environment or version. */
    name: string;
    state: 'running' | 'ok' | 'failed';
    at: number;
    url: string;
}

export interface GitHubState {
    login: string;
    /** Repos you may write to. */
    own: string[];
    pulls: GitHubPull[];
    issues: GitHubIssue[];
    boards: GitHubBoard[];
    /** Newest first: what was deployed or released where. */
    deploys: GitHubDeploy[];
    updatedAt: number;
    /** What GitHub does not hand out although the rest came. */
    warnings: string[];
    /** Why nothing new is coming right now, otherwise empty. */
    error: string;
}

export interface BoardItem {
    id: string;
    kind: 'issue' | 'pull' | 'draft';
    title: string;
    /** Empty for drafts that are only on the board. */
    repo: string;
    number: number;
    url: string;
    isClosed: boolean;
    /** Further fields such as area and priority. */
    tags: GitHubLabel[];
    labels: GitHubLabel[];
}

/** Where an entry of a roadmap should go, all ids from GitHub. */
export interface BoardWish {
    board: string;
    item: string;
    option: string;
}

/** An issue or PR on a roadmap, with all statuses that exist there. */
export interface BoardPlace extends BoardWish {
    title: string;
    options: { id: string; name: string; color: string }[];
}

export type IssueState = 'open' | 'completed' | 'not_planned';

export interface TaskComment {
    author: string;
    text: string;
    at: number;
}

export interface BoardColumn {
    name: string;
    /** Id of the status, empty for entries without one. */
    option: string;
    color: string;
    items: BoardItem[];
}

/** A just created issue, as far as a message needs it. */
export interface NewIssue {
    repo: string;
    number: number;
    title: string;
    url: string;
    author: string;
    isOpen: boolean;
}

/** What is entered in the app as a new issue. */
export interface IssueDraft {
    repo: string;
    title: string;
    body: string;
    labels: string[];
}

/** A task from GitHub that a session starts with. */
export interface GitHubTask {
    kind: 'issue' | 'pull';
    repo: string;
    number: number;
    title: string;
}

/** What is only read when unfolding. */
export interface GitHubDetail {
    body: string;
    /** The last comments, the newest last. */
    comments: TaskComment[];
    failedChecks: string[];
}
