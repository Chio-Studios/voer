import type { BoardColumn, BoardItem, Checks, GitHubBoard, GitHubBuild, GitHubDeploy, GitHubDetail, GitHubIssue, GitHubLabel, GitHubPull, GitHubState, GitHubTask } from '../../shared/github.ts';
import { mapLimited, run } from '../lib/run.ts';
import { findTool } from '../lib/tools.ts';
import { type Fields, isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const PER_QUERY = 8;
const MAX_PAGES = 6;
export const gh = (args: string[], options: Parameters<typeof run>[2]) => run(findTool('gh') ?? 'gh', args, options);
const OWN = new Set(['ADMIN', 'MAINTAIN', 'WRITE']);
export const REPO = /^[\w.-]+\/[\w.-]+$/;

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');
export const nodes = (value: unknown): Fields[] => (isFields(value) && Array.isArray(value.nodes) ? value.nodes.filter(isFields) : []);
export const at = (value: unknown): number => Date.parse(text(value)) || 0;
export const field = (value: unknown, name: string): unknown => (isFields(value) ? value[name] : undefined);

/** `owner/name` from the address of a remote, empty if it is not on GitHub. */
export function repoName(remote: string): string {
    return /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(remote.trim())?.[1] ?? '';
}

const PLAIN = '#8b949e';
/** Boards call their colors by name. */
const BOARD_COLORS: Record<string, string> = { GRAY: PLAIN, BLUE: '#4493f8', GREEN: '#3fb950', YELLOW: '#d29922', ORANGE: '#db6d28', RED: '#f85149', PINK: '#db61a2', PURPLE: '#ab7df8' };
export const boardColor = (value: unknown) => BOARD_COLORS[text(value)] ?? PLAIN;

/** The color ends up in the interface's style, so only what is certainly a color. */
export function readLabels(value: unknown): GitHubLabel[] {
    return nodes(value).map((label) => ({ name: text(label.name), color: /^[0-9a-f]{6}$/i.test(text(label.color)) ? `#${text(label.color)}` : PLAIN }));
}

const amount = (value: unknown) => Number(field(value, 'totalCount')) || 0;

async function ask(args: string[]): Promise<{ answer: unknown; complaint: string }> {
    try {
        return { answer: JSON.parse(await gh(['api', 'graphql', ...args], { timeout: 30_000 })), complaint: '' };
    } catch (error) {
        // If only a part is missing, gh reports an error and still delivers the rest.
        const output = isFields(error) ? text(error.stdout) : '';
        const complaint = (isFields(error) && text(error.stderr).trim()) || (error instanceof Error ? error.message : String(error));
        if (!output.trim().startsWith('{')) throw new Error(complaint);
        return { answer: JSON.parse(output), complaint };
    }
}

const EXPECTED = /Could not resolve to a Repository/;

export async function query(source: string, variables: Record<string, string> = {}, numbers: Record<string, number> = {}, warnings?: Set<string>): Promise<Fields> {
    const fields = [...Object.entries(variables).flatMap(([key, value]) => ['-f', `${key}=${value}`]), ...Object.entries(numbers).flatMap(([key, value]) => ['-F', `${key}=${value}`])];
    const { answer, complaint } = await ask(['-f', `query=${source}`, ...fields]);
    const errors = field(answer, 'errors');
    const messages = Array.isArray(errors) ? errors.map((entry) => `${text(field(entry, 'type'))} ${text(field(entry, 'message'))}`.trim()) : [];
    const data = field(answer, 'data');
    if (!isFields(data)) throw new Error(messages.join('\n') || complaint || t.git.githubRejectedTheRequest);
    for (const message of messages) if (!EXPECTED.test(message)) warnings?.add(message);
    return data;
}

const NO_BOARDS = /required scopes|INSUFFICIENT_SCOPES/i;

async function readViewer(warnings: Set<string>): Promise<unknown> {
    try {
        return field(await query(`{ viewer { login ${BOARD_PART} organizations(first: 20) { nodes { login ${BOARD_PART} } } } }`, {}, {}, warnings), 'viewer');
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (!NO_BOARDS.test(reason)) throw error;
        warnings.add(reason);
        return field(await query('{ viewer { login } }'), 'viewer');
    }
}

const CHECKS: Record<string, Checks> = { SUCCESS: 'ok', FAILURE: 'failed', ERROR: 'failed', PENDING: 'running', EXPECTED: 'running' };

const GREEN = new Set(['SUCCESS', 'NEUTRAL']);

/** How many checks are green, skipped ones don't count. */
function countChecks(contexts: unknown): { green: number; all: number } {
    const counts = [field(contexts, 'checkRunCountsByState'), field(contexts, 'statusContextCountsByState')].flatMap((entry) => (Array.isArray(entry) ? entry.filter(isFields) : [])).filter((entry) => entry.state !== 'SKIPPED');
    const sum = (entries: Fields[]) => entries.reduce((total, entry) => total + (Number(entry.count) || 0), 0);
    return { green: sum(counts.filter((entry) => GREEN.has(text(entry.state)))), all: sum(counts) };
}

export function readPull(node: Fields, repo: string, login: string): GitHubPull {
    const commit = field(nodes(node.commits)[0], 'commit');
    const author = text(field(node.author, 'login'));
    return {
        repo,
        number: Number(node.number),
        title: text(node.title),
        url: text(node.url),
        branch: text(node.headRefName),
        author,
        isDraft: node.isDraft === true,
        checks: CHECKS[text(field(field(commit, 'statusCheckRollup'), 'state'))] ?? 'none',
        checkCount: countChecks(field(field(commit, 'statusCheckRollup'), 'contexts')),
        review: node.reviewDecision === 'APPROVED' ? 'approved' : node.reviewDecision === 'CHANGES_REQUESTED' ? 'changes' : 'open',
        openThreads: nodes(node.reviewThreads).filter((thread) => thread.isResolved === false).length,
        isMine: author === login,
        wantsReview: nodes(node.reviewRequests).some((request) => text(field(request.requestedReviewer, 'login')) === login),
        hasConflict: node.mergeable === 'CONFLICTING',
        labels: readLabels(node.labels),
        comments: amount(node.comments),
        additions: Number(node.additions) || 0,
        deletions: Number(node.deletions) || 0,
        files: Number(node.changedFiles) || 0,
        createdAt: at(node.createdAt),
        updatedAt: at(node.updatedAt),
    };
}

function readIssue(node: Fields, repo: string, login: string): GitHubIssue {
    return {
        repo,
        number: Number(node.number),
        title: text(node.title),
        url: text(node.url),
        labels: readLabels(node.labels),
        author: text(field(node.author, 'login')),
        milestone: text(field(node.milestone, 'title')),
        comments: amount(node.comments),
        createdAt: at(node.createdAt),
        isMine: nodes(node.assignees).some((person) => text(person.login) === login),
        updatedAt: at(node.updatedAt),
    };
}

const REPO_PART = `nameWithOwner viewerPermission
latestRelease { tagName publishedAt url }
deployments(first: 6, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { environment createdAt latestStatus { state environmentUrl logUrl } } }
issues(states: OPEN, first: 60, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { number title url createdAt updatedAt author { login } milestone { title } comments { totalCount } labels(first: 8) { nodes { name color } } assignees(first: 5) { nodes { login } } } }
pullRequests(states: OPEN, first: 20, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { number title url createdAt updatedAt mergeable additions deletions changedFiles comments { totalCount } labels(first: 8) { nodes { name color } } isDraft headRefName reviewDecision author { login } reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } } } } reviewThreads(first: 60) { nodes { isResolved } } commits(last: 1) { nodes { commit { statusCheckRollup { state contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } } } }`;
const BOARD_PART = 'projectsV2(first: 20, query: "is:open") { nodes { id title url items { totalCount } } }';

export async function readGitHub(names: string[]): Promise<GitHubState> {
    const warnings = new Set<string>();
    const viewer = await readViewer(warnings);
    const login = text(field(viewer, 'login'));
    const owners = [{ login, projectsV2: field(viewer, 'projectsV2') }, ...nodes(field(viewer, 'organizations'))];
    const boards = owners.flatMap((owner) => nodes(owner.projectsV2).map((board): GitHubBoard => ({ id: text(board.id), owner: text(owner.login), title: text(board.title), url: text(board.url), amount: Number(field(board.items, 'totalCount')) || 0 })));
    const wanted = [...new Set(names)].filter((name) => REPO.test(name));
    const groups = Array.from({ length: Math.ceil(wanted.length / PER_QUERY) }, (_, index) => wanted.slice(index * PER_QUERY, (index + 1) * PER_QUERY));
    const answers = await mapLimited(groups, 3, (group) =>
        query(`{ ${group.map((name, index) => `r${index}: repository(owner: "${name.split('/')[0]}", name: "${name.split('/')[1]}") { ${REPO_PART} }`).join('\n')} }`, {}, {}, warnings),
    );
    if (groups.length > 0 && answers.length === 0) throw new Error(t.git.githubDeliveredNoIssues);
    const repos = answers.flatMap((answer) => Object.values(answer).filter(isFields));
    // In cloned projects of other people only your own things concern you.
    const isOwn = (repo: Fields) => OWN.has(text(repo.viewerPermission));
    const newest = <T extends { updatedAt: number }>(entries: T[]) => entries.sort((a, b) => b.updatedAt - a.updatedAt);
    return {
        login,
        own: repos.filter(isOwn).map((repo) => text(repo.nameWithOwner)),
        boards: boards.filter((board) => board.amount > 0).sort((a, b) => b.amount - a.amount),
        pulls: newest(repos.flatMap((repo) => nodes(repo.pullRequests).map((node) => readPull(node, text(repo.nameWithOwner), login)).filter((pull) => isOwn(repo) || pull.isMine || pull.wantsReview))),
        issues: newest(repos.flatMap((repo) => nodes(repo.issues).map((node) => readIssue(node, text(repo.nameWithOwner), login)).filter((issue) => isOwn(repo) || issue.isMine))),
        deploys: repos.filter(isOwn).flatMap((repo) => readDeploys(repo, text(repo.nameWithOwner))).sort((a, b) => b.at - a.at),
        updatedAt: Date.now(),
        warnings: [...warnings],
        error: '',
    };
}

const KINDS: Record<string, BoardItem['kind']> = { Issue: 'issue', PullRequest: 'pull', DraftIssue: 'draft' };

const BOARD_QUERY = `query($id: ID!, $after: String) { node(id: $id) { ... on ProjectV2 {
field(name: "Status") { ... on ProjectV2SingleSelectField { options { id name color } } }
items(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id isArchived
content { __typename ... on Issue { number title url closed labels(first: 6) { nodes { name color } } repository { nameWithOwner } } ... on PullRequest { number title url closed labels(first: 6) { nodes { name color } } repository { nameWithOwner } } ... on DraftIssue { title } }
fieldValues(first: 12) { nodes { ... on ProjectV2ItemFieldSingleSelectValue { name color field { ... on ProjectV2SingleSelectField { name } } } } } } } } } }`;

/** A board with its columns in the order it has on GitHub. */
export async function readBoard(id: string): Promise<BoardColumn[]> {
    const columns = new Map<string, BoardItem[]>();
    const colors = new Map<string, string>();
    const ids = new Map<string, string>();
    let after = '';
    for (let page = 0; page < MAX_PAGES; page++) {
        const board = field(await query(BOARD_QUERY, { id, ...(after ? { after } : {}) }), 'node');
        const options = field(field(board, 'field'), 'options');
        if (page === 0 && Array.isArray(options)) {
            for (const option of options) {
                columns.set(text(field(option, 'name')), []);
                ids.set(text(field(option, 'name')), text(field(option, 'id')));
                colors.set(text(field(option, 'name')), boardColor(field(option, 'color')));
            }
        }
        const items = field(board, 'items');
        for (const node of nodes(items)) {
            const { content } = node;
            if (!isFields(content) || node.isArchived === true) continue;
            const values = nodes(node.fieldValues).filter((value) => value.name);
            const status = text(values.find((value) => field(value.field, 'name') === 'Status')?.name) || t.git.noStatus;
            const item: BoardItem = {
                id: text(node.id),
                kind: KINDS[text(content.__typename)] ?? 'draft',
                title: text(content.title),
                repo: text(field(content.repository, 'nameWithOwner')),
                number: Number(content.number) || 0,
                url: text(content.url),
                isClosed: content.closed === true,
                tags: values.filter((value) => field(value.field, 'name') !== 'Status').map((value) => ({ name: text(value.name), color: boardColor(value.color) })),
                labels: readLabels(content.labels),
            };
            columns.set(status, [...(columns.get(status) ?? []), item]);
        }
        const info = field(items, 'pageInfo');
        after = text(field(info, 'endCursor'));
        if (field(info, 'hasNextPage') !== true || !after) break;
    }
    return [...columns].map(([name, items]) => ({ name, option: ids.get(name) ?? '', color: colors.get(name) ?? PLAIN, items }));
}

const DETAIL_QUERY = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issueOrPullRequest(number: $number) {
... on Issue { body comments(last: 20) { nodes { body createdAt author { login } } } }
... on PullRequest { body comments(last: 20) { nodes { body createdAt author { login } } } commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 60) { nodes { ... on CheckRun { name conclusion } ... on StatusContext { context state } } } } } } } }
} } }`;
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'STARTUP_FAILURE', 'ACTION_REQUIRED']);
const MOST_TEXT = 12_000;
/** Templates contain invisible hints that only get in the way when reading. */
export const readable = (value: unknown) => text(value).replace(/<!--[\s\S]*?-->/g, '').trim().slice(0, MOST_TEXT);

export async function readDetail({ repo, number }: GitHubTask): Promise<GitHubDetail> {
    const [owner = '', name = ''] = repo.split('/');
    const node = field(field(await query(DETAIL_QUERY, { owner, name }, { number }), 'repository'), 'issueOrPullRequest');
    if (!isFields(node)) throw new Error(t.git.githubNoLongerKnows);
    const commit = field(nodes(node.commits)[0], 'commit');
    const checks = nodes(field(field(commit, 'statusCheckRollup'), 'contexts'));
    return {
        body: readable(node.body),
        comments: nodes(node.comments).map((comment) => ({ author: text(field(comment.author, 'login')), text: readable(comment.body), at: at(comment.createdAt) })),
        failedChecks: checks.filter((check) => FAILED.has(text(check.conclusion) || text(check.state))).map((check) => text(check.name) || text(check.context)),
    };
}

const DEPLOY_STATES: Record<string, GitHubDeploy['state']> = { ACTIVE: 'ok', SUCCESS: 'ok', FAILURE: 'failed', ERROR: 'failed', IN_PROGRESS: 'running', PENDING: 'running', QUEUED: 'running', WAITING: 'running' };
const RECENT = 60 * 86_400_000;

/** The latest deploy per environment and the latest version. Superseded ones (`INACTIVE`) don't count. */
export function readDeploys(repo: Fields, name: string, now = Date.now()): GitHubDeploy[] {
    const perPlace = new Map<string, GitHubDeploy>();
    for (const node of nodes(repo.deployments)) {
        const status = node.latestStatus;
        const state = DEPLOY_STATES[text(field(status, 'state'))];
        const place = text(node.environment);
        if (state && !perPlace.has(place)) perPlace.set(place, { repo: name, kind: 'deploy', name: place, state, at: at(node.createdAt), url: text(field(status, 'environmentUrl')) || text(field(status, 'logUrl')) || `https://github.com/${name}/deployments` });
    }
    const { latestRelease } = repo;
    const release: GitHubDeploy[] = isFields(latestRelease) ? [{ repo: name, kind: 'release', name: text(latestRelease.tagName), state: 'ok', at: at(latestRelease.publishedAt), url: text(latestRelease.url) }] : [];
    return [...perPlace.values(), ...release].filter((entry) => now - entry.at < RECENT);
}

const RUNS = 20;
const BUILD_STATES: Record<string, GitHubBuild['state']> = { success: 'ok', neutral: 'ok', failure: 'failed', timed_out: 'failed', startup_failure: 'failed', action_required: 'failed', cancelled: 'cancelled' };

/** Runs of a repo, without skipped ones. */
export function readRuns(repo: string, answer: unknown): GitHubBuild[] {
    const runs = field(answer, 'workflow_runs');
    return (Array.isArray(runs) ? runs.filter(isFields) : []).flatMap((entry): GitHubBuild[] => {
        const state = entry.status === 'completed' ? BUILD_STATES[text(entry.conclusion)] : 'running';
        if (!state) return [];
        return [{ repo, id: Number(entry.id), name: text(entry.name), title: text(entry.display_title), branch: text(entry.head_branch), state, startedAt: at(entry.run_started_at), updatedAt: at(entry.updated_at), url: text(entry.html_url) }];
    });
}

export async function readBuilds(repos: string[]): Promise<GitHubBuild[]> {
    const found = await mapLimited(repos.filter((repo) => REPO.test(repo)), 4, async (repo) => readRuns(repo, JSON.parse(await gh(['api', `repos/${repo}/actions/runs?per_page=${RUNS}`], { timeout: 20_000 }))));
    return found.flat().sort((a, b) => b.startedAt - a.startedAt);
}
