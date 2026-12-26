import type { GitHubIssue } from '../../shared/github.ts';
import type { Project } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';

const URGENT = /kritisch|critical|urgent|dringend|(priority|prio|priorität)\W*(high|hoch|1)\b/i;
const NEWEST = 4;

export const isUrgent = (issue: GitHubIssue) => issue.labels.some((label) => URGENT.test(label.name));

/** Open issues per repo, urgent ones first, then the most recently changed. */
export function issueGroups(issues: GitHubIssue[]): { repo: string; amount: number; shown: GitHubIssue[] }[] {
    const repos = Map.groupBy(issues, (issue) => issue.repo);
    return [...repos]
        .map(([repo, all]) => ({ repo, amount: all.length, shown: [...all].sort((a, b) => Number(isUrgent(b)) - Number(isUrgent(a)) || b.updatedAt - a.updatedAt).slice(0, NEWEST) }))
        .sort((a, b) => b.amount - a.amount);
}

export const unsavedNote = ({ changed, ahead }: Project) => [changed > 0 && t.overview.changed(changed), ahead > 0 && t.overview.notPushed(ahead)].filter(Boolean).join(', ');

/** What is only on this Mac, the most recently edited first. */
export const unsavedProjects = (projects: Project[]) => projects.filter((project) => project.changed > 0 || project.ahead > 0).sort((a, b) => b.lastCommitAt - a.lastCommitAt);
