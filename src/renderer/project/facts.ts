import type { GitHubDeploy, GitHubIssue, GitHubTask } from '../../shared/github.ts';
import type { ProjectBranch } from '../../shared/project.ts';
import type { SessionSummary } from '../../shared/types.ts';

export const isUnsaved = ({ state }: ProjectBranch) => state === 'local' || state === 'ahead';

/** The branches by what is up with them. */
export function branchGroups(branches: ProjectBranch[]) {
    const amount = (state: ProjectBranch['state']) => branches.filter((branch) => branch.state === state).length;
    return { local: amount('local'), ahead: amount('ahead'), gone: amount('gone'), safe: amount('safe') };
}

/** “#925” or “#925 Title” means an open issue of the project. */
export function issueIn(text: string, issues: GitHubIssue[], repo: string): GitHubTask | undefined {
    const number = Number(/^\s*#(\d+)\b/.exec(text)?.[1]);
    const issue = issues.find((entry) => entry.repo === repo && entry.number === number);
    return issue && { kind: 'issue', repo, number, title: issue.title };
}

/** The open session working in this folder. */
export const sessionIn = (path: string, sessions: SessionSummary[], startedIn: Map<string, string | undefined>) => sessions.find((session) => session.state !== 'ended' && !session.lead && (startedIn.get(session.id) ?? session.repos[0]) === path);

/** What is currently deployed: the latest version, otherwise the latest deploy. */
export function liveNow(deploys: GitHubDeploy[], repo: string): GitHubDeploy | undefined {
    const own = deploys.filter((deploy) => repo !== '' && deploy.repo === repo && deploy.state === 'ok').sort((a, b) => b.at - a.at);
    return own.find((deploy) => deploy.kind === 'release') ?? own[0];
}
