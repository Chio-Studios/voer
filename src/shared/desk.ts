/** `app`: installed. `test`: test version next to the installed one. `source`: straight from the source folder. */
export type AppRole = 'app' | 'test' | 'source';

/** A version people can download. */
export interface Release {
    version: string;
    /** What is new, as Markdown. */
    notes: string;
    /** Page on GitHub. */
    url: string;
}

export interface UpdateState {
    role: AppRole;
    version: string;
    /** Source folder on this Mac, empty if there is none. Without one new versions come from GitHub. */
    source: string;
    /** Built from a source folder that is no longer there, so new versions come from GitHub. */
    isSourceGone?: boolean;
    /** Where the running app is, for example `~/Applications/Voer.app` in full. */
    place: string;
    /** Version the source folder is at, it may be newer than the running app. */
    sourceVersion: string;
    /** Commits since the state of the running app, the newest first. */
    commits: string[];
    /** Changed files that are not in any commit yet. */
    changed: number;
    phase: 'idle' | 'building' | 'downloading' | 'failed' | 'built' | 'testing' | 'waiting';
    output: string;
    /** Newer than the running one. */
    release?: Release;
    /** When GitHub was last asked, 0 before the first time. */
    checkedAt: number;
    /** Share of the download, 0 to 1. */
    progress: number;
    /** How the last swap ended, shown once after the restart. */
    last?: { isDone: boolean; release?: Release };
}

export interface Mail {
    account: string;
    from: string;
    subject: string;
}

export interface MailState {
    isOn: boolean;
    mails: Mail[];
    errors: string[];
    at: number;
}
