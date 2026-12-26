import type { PushBranch, PushProject } from '../../shared/push.ts';
import { count, daysAgo } from '../lib/format.ts';
import { byAlphabet } from '../../shared/words.ts';
import { t } from '../../texts/index.ts';

export const keyOf = (path: string, branch: string) => `${path}\n${branch}`;

/** The branch exists on GitHub, nothing is missing there, and nothing suggests a deploy. */
export const isEasy = ({ branches, blocked, isForeign }: PushProject) => blocked === '' && !isForeign && branches.length === 1 && branches.every((branch) => !branch.isNew && branch.behind === 0 && branch.live === 'no');

export const canPush = (project: PushProject, branch: PushBranch) => project.blocked === '' && branch.behind === 0;

export interface PushGroups {
    decide: PushProject[];
    easy: PushProject[];
    /** Locked or not on GitHub. */
    blocked: PushProject[];
}

export function groupPlan(plan: PushProject[]): PushGroups {
    const sorted = [...plan].sort((a, b) => b.commits - a.commits || byAlphabet(a.name, b.name));
    return { decide: sorted.filter((project) => project.blocked === '' && !isEasy(project)), easy: sorted.filter(isEasy), blocked: sorted.filter((project) => project.blocked !== '') };
}

/** Only what can go up without further ado is preselected. */
export const firstChoice = (plan: PushProject[]) => new Set(plan.filter(isEasy).flatMap((project) => project.branches.map((branch) => keyOf(project.path, branch.name))));

export function projectText(project: PushProject, now: number): string {
    const [first] = project.branches;
    const rest = project.changed > 0 ? t.project.notCommittedYetHere(count(project.changed, t.project.file, t.project.files), project.changed === 1 ? t.project.stays : t.project.stay) : '';
    if (project.branches.length === 1 && first) return `${first.name}, ${count(first.commits, t.project.commit, t.project.commits)}, ${daysAgo(first.lastCommitAt, now)}${rest}`;
    const fresh = project.branches.filter((branch) => branch.isNew).length;
    return t.project.branches3(project.branches.length, fresh > 0 ? t.project.ofThemNotOnGithub(fresh) : '', count(project.commits, t.project.commit, t.project.commits), rest);
}

export interface BranchNote {
    text: string;
    tone: 'alert' | 'open' | 'plain';
}

/** The most important thing that speaks against a quick push. */
export function branchNote(branch: PushBranch): BranchNote | undefined {
    if (branch.behind > 0) return { text: t.project.thereIsSomethingNewer, tone: 'open' };
    if (branch.live === 'yes') return { text: t.project.aPushGoesLive, tone: 'alert' };
    if (branch.live === 'maybe') return { text: t.project.goLive(branch.isNew ? t.project.newBranchCould : t.project.could, branch.liveSign), tone: 'open' };
    return branch.isNew ? { text: t.project.branchIsNewlyCreated, tone: 'open' } : undefined;
}
