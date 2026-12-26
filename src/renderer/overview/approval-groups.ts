import { closesIssue, type Approval } from '../../shared/approvals.ts';
import type { Settings } from '../../shared/types.ts';

export interface ApprovalGroup {
    project: string;
    open: Approval[];
    /** How many issues approving all of them closes. */
    closing: number;
}

/** Everything open per project, the one with the newest entry first. */
export function groupsOf(approvals: Approval[], settings: Pick<Settings, 'closesIssues' | 'keepIssuesOpen'>): ApprovalGroup[] {
    const open = approvals.filter((entry) => entry.state === 'open');
    return [...new Set(open.map((entry) => entry.project))].map((project) => {
        const own = open.filter((entry) => entry.project === project);
        return { project, open: own, closing: own.filter((entry) => closesIssue(entry, settings)).length };
    });
}

/** One after the other; what does not work stays in the list and does not stop the others. */
export async function passAll(open: Pick<Approval, 'id'>[], pass: (id: string) => Promise<void>, onStep: (done: number) => void): Promise<number> {
    let failed = 0;
    for (const [index, { id }] of open.entries()) {
        await pass(id).catch(() => failed++);
        onStep(index + 1);
    }
    return failed;
}
