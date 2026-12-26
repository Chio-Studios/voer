import type { OpenTerminal, SessionSummary } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';

const MAX_TEXT = 20_000;

export interface TeamAccess {
    sessions: () => SessionSummary[];
    terminals: () => OpenTerminal[];
    deliver: (terminalId: string, text: string, isSent: boolean) => void;
}

/** A worker has no input of its own. Whatever it should get therefore goes to its lead as a task. */
export class Team {
    private readonly access: TeamAccess;

    constructor(access: TeamAccess) {
        this.access = access;
    }

    tell(workerId: string, text: string): void {
        const words = text.trim().slice(0, MAX_TEXT);
        if (!words) throw new Error(t.sessions.theTextIsMissing);
        const worker = this.find(workerId);
        this.toLead(worker, t.sessions.pass(this.nameOf(worker), words));
    }

    stop(workerId: string): void {
        const worker = this.find(workerId);
        if (worker.state === 'ended') throw new Error(t.sessions.isAlreadyFinished(worker.title));
        this.toLead(worker, t.sessions.stopYourWorkerNow(this.nameOf(worker)));
    }

    private nameOf({ id, title }: SessionSummary): string {
        return t.sessions.id(title, id.replace(/^agent-/, ''));
    }

    private find(workerId: string): SessionSummary {
        const worker = this.access.sessions().find((session) => session.id === workerId && session.lead);
        if (!worker) throw new Error(t.sessions.thisWorkerNoLongerExists);
        return worker;
    }

    private toLead(worker: SessionSummary, text: string): void {
        const lead = this.access.sessions().find((session) => session.id === worker.lead);
        const terminal = this.access.terminals().find((entry) => entry.sessionId === worker.lead);
        if (!lead || !terminal?.running) throw new Error(t.sessions.theLeadDoesNotRun);
        // With an open question the text would become the answer.
        if (lead.state === 'asks') throw new Error(t.sessions.isWaitingForAnAnswer(lead.title));
        this.access.deliver(terminal.id, text, true);
    }
}
