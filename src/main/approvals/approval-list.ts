import { randomUUID } from 'node:crypto';
import type { Approval, ApprovalIssue } from '../../shared/approvals.ts';
import { isFields, type Fields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { SpokenError, t } from '../../texts/index.ts';

const MOST_OPEN = 100;
const MOST_DECIDED = 60;
const STATES: Approval['state'][] = ['open', 'passed', 'returned'];

const isIssue = (value: unknown): value is ApprovalIssue => isFields(value) && typeof value.repo === 'string' && Number.isInteger(value.number);

function readApproval(value: Fields): Approval[] {
    const { id, project, title, changes, check, url, issue, terminalId, sessionId, createdAt, decidedAt, feedback } = value;
    const state = STATES.find((known) => known === value.state);
    if (!state || typeof id !== 'string' || typeof project !== 'string' || typeof title !== 'string' || typeof createdAt !== 'number') return [];
    return [
        {
            id,
            project,
            title,
            changes: String(changes ?? ''),
            check: String(check ?? ''),
            terminalId: String(terminalId ?? ''),
            createdAt,
            state,
            ...(typeof url === 'string' ? { url } : {}),
            ...(isIssue(issue) ? { issue: { repo: issue.repo, number: issue.number } } : {}),
            ...(typeof sessionId === 'string' ? { sessionId } : {}),
            ...(typeof decidedAt === 'number' ? { decidedAt } : {}),
            ...(typeof feedback === 'string' ? { feedback } : {}),
        },
    ];
}

/** The approval list on disk, newest first. */
export class ApprovalList {
    entries: Approval[];
    private readonly path: string;
    private readonly onChange: (entries: Approval[]) => void;

    constructor(path: string, onChange: (entries: Approval[]) => void) {
        this.path = path;
        this.onChange = onChange;
        const saved = readJson(path);
        this.entries = Array.isArray(saved) ? saved.filter(isFields).flatMap(readApproval) : [];
    }

    /** Entering the same thing again replaces the old entry, for example after a fix. */
    add(content: Omit<Approval, 'id' | 'createdAt' | 'state'>): Approval {
        const isSame = (entry: Approval) => entry.state !== 'passed' && entry.project === content.project && entry.title.toLowerCase() === content.title.toLowerCase();
        const others = this.entries.filter((entry) => !isSame(entry));
        if (others.filter((entry) => entry.state === 'open').length >= MOST_OPEN) throw new SpokenError(() => t.sessions.theApprovalListIsFull);
        const made: Approval = { ...content, id: randomUUID(), createdAt: Date.now(), state: 'open' };
        this.save([made, ...others]);
        return made;
    }

    open(id: string): Approval {
        const found = this.entries.find((entry) => entry.id === id && entry.state !== 'passed');
        if (!found) throw new SpokenError(() => t.sessions.thisEntryNoLongerExists);
        return found;
    }

    decide(id: string, state: 'passed' | 'returned', feedback?: string): void {
        this.save(this.entries.map((entry) => (entry.id === id ? { ...entry, state, decidedAt: Date.now(), ...(feedback ? { feedback } : {}) } : entry)));
    }

    remove(id: string): void {
        this.save(this.entries.filter((entry) => entry.id !== id));
    }

    private save(entries: Approval[]): void {
        const decided = entries.filter((entry) => entry.state === 'passed').sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0));
        const tooOld = new Set(decided.slice(MOST_DECIDED));
        this.entries = entries.filter((entry) => !tooOld.has(entry));
        writeJson(this.path, this.entries);
        this.onChange(this.entries);
    }
}
