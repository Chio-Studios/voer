import type { OpenTerminal, Settings } from './types.ts';

export interface ApprovalIssue {
    repo: string;
    number: number;
}

/** Something built that is waiting for an OK. A session may enter it, only the person may approve it. */
export interface Approval {
    id: string;
    /** Folder of the project. */
    project: string;
    title: string;
    changes: string;
    /** How to check it. */
    check: string;
    /** Page for the preview. */
    url?: string;
    issue?: ApprovalIssue;
    /** Who entered it. `/clear` changes the session in the same window, hence both. */
    terminalId: string;
    sessionId?: string;
    createdAt: number;
    state: 'open' | 'passed' | 'returned';
    decidedAt?: number;
    /** What is not right. */
    feedback?: string;
}

export const issueName = ({ repo, number }: ApprovalIssue) => `${repo}#${number}`;

const isIn = (repos: string[], repo: string) => repos.some((entry) => entry.toLowerCase() === repo.toLowerCase());

/** In this repo the app never closes an issue, whichever button it is. */
export const keepsIssuesOpen = isIn;

/** Approving only means that it fits. It closes the linked issue only in repos where the person has switched that on. */
export const closesIssue = ({ issue }: Pick<Approval, 'issue'>, { closesIssues, keepIssuesOpen }: Pick<Settings, 'closesIssues' | 'keepIssuesOpen'>): boolean => issue !== undefined && isIn(closesIssues, issue.repo) && !isIn(keepIssuesOpen, issue.repo);

/** The window in which the work was done, if it is still open. */
export const terminalOf = ({ terminalId, sessionId }: Approval, terminals: OpenTerminal[]) => terminals.find((entry) => entry.id === terminalId) ?? terminals.find((entry) => sessionId !== undefined && entry.sessionId === sessionId);
