import { closesIssue, issueName, terminalOf, type Approval, type ApprovalIssue } from '../../shared/approvals.ts';
import type { OpenTerminal, Snapshot } from '../../shared/types.ts';
import type { ApprovalList } from './approval-list.ts';
import { t } from '../../texts/index.ts';

/** What a session enters, not checked yet. */
export interface ApprovalWish {
    project: string;
    title: string;
    changes: string;
    check: string;
    url: string;
    issue: string;
}

interface ApprovalsDeps {
    state: () => Pick<Snapshot, 'projects' | 'sessions' | 'terminals' | 'settings'>;
    closeIssue: (issue: ApprovalIssue) => Promise<void>;
    openSession: (sessionId: string) => OpenTerminal;
    /** Puts the text into the input; if the session is paused, it waits there. */
    handOver: (terminalId: string, text: string) => void;
    newSession: (project: string, draft: string) => OpenTerminal;
    showPage: (terminalId: string, page: { url: string; title: string; note: string }) => void;
    ownerName: () => string;
}

const MOST_FEEDBACK = 4000;
const ISSUE = /^(?:https:\/\/github\.com\/)?(?:([\w.-]+\/[\w.-]+)(?:#|\/issues\/))?#?(\d{1,9})$/;

/** “12”, “#12”, “owner/repo#12” or the address of the issue. */
export function parseIssue(text: string, ownRepo: string): ApprovalIssue {
    const [, repo = ownRepo, number] = ISSUE.exec(text.trim()) ?? [];
    if (!number || !repo) throw new Error(`“${text}” is not an issue. Expected is for example owner/repo#12.`);
    return { repo, number: Number(number) };
}

export class Approvals {
    private readonly list: ApprovalList;
    private readonly deps: ApprovalsDeps;
    /** A double click should not close twice or write twice. */
    private readonly deciding = new Set<string>();

    constructor(list: ApprovalList, deps: ApprovalsDeps) {
        this.list = list;
        this.deps = deps;
    }

    /** The only way for a session. Approving, sending back and removing only work through the interface. */
    request(terminalId: string, wish: ApprovalWish): string {
        const { projects, terminals } = this.deps.state();
        const { title, changes, check } = wish;
        if (!title || !changes || !check) throw new Error('Title, changes or how to check it is missing.');
        const path = wish.project || this.projectOf(terminalId);
        const project = projects.find((entry) => entry.path === path);
        if (!project) throw new Error(path ? `${path} is not a project on this computer. Give the full path of the Git repo.` : 'Give the full path of the project with project.');
        if (wish.url && (!URL.canParse(wish.url) || !/^https?:$/.test(new URL(wish.url).protocol))) throw new Error('url is not a web address.');
        const sessionId = terminals.find((entry) => entry.id === terminalId)?.sessionId;
        this.list.add({ project: path, title, changes, check, terminalId, ...(sessionId ? { sessionId } : {}), ...(wish.url ? { url: new URL(wish.url).href } : {}), ...(wish.issue ? { issue: parseIssue(wish.issue, project.github) } : {}) });
        return `“${title}” is in the approval list. Only ${this.deps.ownerName()} can approve it.`;
    }

    private projectOf(terminalId: string): string {
        const { terminals, sessions, settings } = this.deps.state();
        const terminal = terminals.find((entry) => entry.id === terminalId);
        const repos = sessions.find((session) => session.id === terminal?.sessionId)?.repos ?? [];
        return terminal?.project ?? repos.find((repo) => repo !== settings.workspace) ?? '';
    }

    /** `closes` is what the clicked button said; without it the setting decides. */
    pass(id: string, closes?: boolean): Promise<void> {
        return this.once(id, async (approval) => {
            const { issue } = approval;
            // If closing fails, the entry stays, otherwise nobody would notice the open issue.
            if (issue && (closes ?? closesIssue(approval, this.deps.state().settings))) await this.deps.closeIssue(issue);
            this.list.decide(id, 'passed');
        });
    }

    giveBack(id: string, feedback: string): Promise<OpenTerminal> {
        const text = feedback.trim().slice(0, MOST_FEEDBACK);
        if (!text) throw new Error(t.sessions.brieflyWrite);
        return this.once(id, async (approval) => {
            const message = t.sessions.approvalThisIsNotRight(approval.title, approval.issue ? ` (${issueName(approval.issue)})` : '', text);
            const terminal = this.reopen(approval);
            if (terminal) this.deps.handOver(terminal.id, message);
            const target = terminal ?? this.deps.newSession(approval.project, t.sessions.projectWhatHadChangedHow(approval.project, message, approval.changes, approval.check));
            this.list.decide(id, 'returned', text);
            return target;
        });
    }

    /** The window for the entry, reopened if necessary. */
    terminal(id: string): OpenTerminal {
        const terminal = this.reopen(this.list.open(id));
        if (!terminal) throw new Error(t.sessions.theSessionForItNo);
        return terminal;
    }

    showPage(id: string): void {
        const approval = this.list.open(id);
        if (approval.url) this.deps.showPage(this.terminal(id).id, { url: approval.url, title: approval.title.slice(0, 60), note: approval.check.slice(0, 240) });
    }

    remove(id: string): void {
        this.list.remove(this.list.open(id).id);
    }

    private reopen(approval: Approval): OpenTerminal | undefined {
        const { terminals, sessions } = this.deps.state();
        const open = terminalOf(approval, terminals);
        if (open || !approval.sessionId || !sessions.some((session) => session.id === approval.sessionId)) return open;
        return this.deps.openSession(approval.sessionId);
    }

    private async once<T>(id: string, work: (approval: Approval) => Promise<T>): Promise<T> {
        const approval = this.list.open(id);
        if (this.deciding.has(id)) throw new Error(t.sessions.thisIsAlreadyRunning);
        this.deciding.add(id);
        try {
            return await work(approval);
        } finally {
            this.deciding.delete(id);
        }
    }
}
