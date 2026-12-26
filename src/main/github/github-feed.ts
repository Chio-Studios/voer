import type { GitHubIssue, GitHubTask, IssueDraft, IssueState, NewIssue, TaskComment } from '../../shared/github.ts';
import { keepsIssuesOpen, type ApprovalIssue } from '../../shared/approvals.ts';
import type { Snapshot } from '../../shared/types.ts';
import { readBuilds, readGitHub } from './github.ts';
import { addComment, checkDraft, checkIsIssue, createIssue, setIssueState } from './github-write.ts';
import { readNewestIssues, type IssueWatch } from './issues.ts';
import { explainGitHub, type Problems } from '../app/problems.ts';
import { t } from '../../texts/index.ts';

const GITHUB_EVERY = 120_000;
/** While something is being watched. */
const GITHUB_LIVE = 30_000;
/** New issues should be noticed right away; one request for all repos together costs next to nothing. */
const ISSUES_EVERY = 25_000;
const BUILDS_EVERY = 60_000;
/** While something is running, checking more often is worth it. */
const BUILDS_LIVE = 15_000;
const BUILD_REPOS = 15;
const COMMITTED_WITHIN = 30 * 86_400_000;
const BUILD_AGE = 14 * 86_400_000;

type FeedState = Pick<Snapshot, 'projects' | 'github' | 'builds' | 'buildsAt' | 'freshIssues' | 'settings'>;

interface FeedOptions {
    state: () => FeedState;
    publish: (part: Partial<FeedState>) => void;
    problems: Problems;
    watch: IssueWatch;
    onNewIssues: (issues: NewIssue[]) => void;
    /** Someone is waiting for a deploy or PR to finish. */
    isWatching: () => boolean;
}

export class GitHubFeed {
    private readonly state: () => FeedState;
    private readonly publish: (part: Partial<FeedState>) => void;
    private readonly problems: Problems;
    private readonly watch: IssueWatch;
    private readonly onNewIssues: (issues: NewIssue[]) => void;
    private readonly isWatching: () => boolean;
    private isStarted = false;
    /** Creating and checking run one after the other, otherwise the app announces its own issue. */
    private queue: Promise<unknown> = Promise.resolve();

    constructor({ state, publish, problems, watch, onNewIssues, isWatching }: FeedOptions) {
        this.isWatching = isWatching;
        this.state = state;
        this.publish = publish;
        this.problems = problems;
        this.watch = watch;
        this.onNewIssues = onNewIssues;
    }

    async start(): Promise<void> {
        if (this.isStarted) return;
        this.isStarted = true;
        await this.refresh();
        let refreshedAt = Date.now();
        setInterval(() => {
            if (Date.now() - refreshedAt < (this.isWatching() ? GITHUB_LIVE : GITHUB_EVERY)) return;
            refreshedAt = Date.now();
            void this.refresh();
        }, 5000).unref();
        const watchIssues = async () => {
            // Without a network the big query already reports the problem.
            await this.checkIssues().catch(() => undefined);
            setTimeout(watchIssues, ISSUES_EVERY).unref();
        };
        void watchIssues();
        const watchBuilds = async () => {
            await this.refreshBuilds().then(
                () => this.problems.clear('builds'),
                (error: unknown) => this.problems.report('builds', error),
            );
            setTimeout(watchBuilds, this.state().builds.some((build) => build.state === 'running') ? BUILDS_LIVE : BUILDS_EVERY).unref();
        };
        await watchBuilds();
    }

    async refresh(): Promise<void> {
        const { projects, github } = this.state();
        try {
            const found = await readGitHub(projects.map((project) => project.github));
            this.publish({ github: found });
            this.tell(found.warnings);
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            const { title } = explainGitHub(reason);
            this.publish({ github: { ...github, error: title } });
            this.tell([reason]);
        }
    }

    checkIssues(): Promise<void> {
        return this.inTurn(async () => {
            const { github, settings } = this.state();
            if (!settings.issueAlerts) return this.watch.forget();
            if (github.own.length === 0) return;
            const fresh = this.watch.check(await readNewestIssues(github.own));
            if (fresh.length === 0 || !this.state().settings.issueAlerts) return;
            this.publish({ freshIssues: [...new Set([...fresh.map(({ url }) => url), ...this.state().freshIssues])] });
            this.onNewIssues(fresh);
            void this.refresh();
        });
    }

    async create(draft: IssueDraft): Promise<GitHubIssue> {
        const checked = checkDraft(draft, this.state().github.own);
        const made = await this.inTurn(async () => {
            const issue = await createIssue(checked, this.state().github.login);
            this.watch.know(issue.repo, issue.number);
            return issue;
        });
        const { github } = this.state();
        this.publish({ github: { ...github, issues: [made, ...github.issues.filter(({ url }) => url !== made.url)] } });
        void this.checkIssues().catch(() => undefined);
        return made;
    }

    async comment(task: GitHubTask, text: string): Promise<TaskComment> {
        const made = await addComment(task, text);
        void this.refresh();
        return made;
    }

    /** Only after the click on “OK”. A session supplies the number, so the app first checks whether it is an issue. */
    async closeApproved({ repo, number }: ApprovalIssue): Promise<void> {
        await checkIsIssue(repo, number);
        await this.setIssueState({ kind: 'issue', repo, number, title: '' }, 'completed');
    }

    async setIssueState(task: GitHubTask, state: IssueState): Promise<void> {
        if (state !== 'open' && keepsIssuesOpen(this.state().settings.keepIssuesOpen, task.repo)) throw new Error(t.git.inTheAppClosesNo(task.repo));
        await setIssueState(task, state);
        const { github } = this.state();
        // The next query takes a while, the card should be gone right away.
        if (state !== 'open') this.publish({ github: { ...github, issues: github.issues.filter(({ repo, number }) => repo !== task.repo || number !== task.number) } });
        void this.refresh();
    }

    private inTurn<T>(work: () => Promise<T>): Promise<T> {
        const result = this.queue.then(work, work);
        this.queue = result.catch(() => undefined);
        return result;
    }

    private tell(reasons: string[]): void {
        const perProblem = new Map(reasons.map((detail) => [explainGitHub(detail).id, { ...explainGitHub(detail), detail }]));
        this.problems.set('github', [...perProblem.values()]);
    }

    /** Only projects that were worked on recently, otherwise it would be dozens of requests per round. */
    async refreshBuilds(): Promise<void> {
        const { projects, github } = this.state();
        const recent = projects.filter((project) => github.own.includes(project.github) && Date.now() - project.lastCommitAt < COMMITTED_WITHIN).sort((a, b) => b.lastCommitAt - a.lastCommitAt);
        const builds = await readBuilds([...new Set(recent.map((project) => project.github))].slice(0, BUILD_REPOS));
        // A red run from weeks ago on a dead branch is no longer an alarm.
        this.publish({ builds: builds.filter((build) => Date.now() - build.updatedAt < BUILD_AGE), buildsAt: Date.now() });
    }
}
