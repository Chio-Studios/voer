import type { BoardPlace, BoardWish, GitHubIssue, GitHubTask, IssueDraft, IssueState, TaskComment } from '../../shared/github.ts';
import type { Fields } from '../lib/fields.ts';
import { at, boardColor, field, gh, nodes, query, readable, readLabels, REPO, text } from './github.ts';
import { isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const MOST_TITLE = 256;
const MOST_BODY = 60_000;
const NODE_ID = /^[\w=-]{1,120}$/;

function explain(error: unknown, what: string): string {
    const said = isFields(error) ? `${text(error.stderr)} ${text(error.stdout)}` : '';
    if (isFields(error) && error.killed === true) return t.git.githubDidNotAnswer;
    if (/issues (are|has been) disabled/i.test(said)) return t.git.issuesAreTurnedOff;
    if (/HTTP 401/.test(said)) return t.git.notSignedInToGithub;
    if (/HTTP 40[34]/.test(said)) return t.git.youLackThePermission(what);
    return `${what}: ${text(isFields(error) ? error.stderr : '').trim().slice(0, 200) || (error instanceof Error ? error.message.slice(0, 200) : t.git.unknownError)}`;
}

/** The only way the app changes something on GitHub over REST. */
async function send(method: 'POST' | 'PATCH', path: string, values: [string, string][], what: string): Promise<Fields> {
    // `-f` takes the text literally, `-F` would turn “@file” into that file's content.
    const fields = values.flatMap(([key, value]) => ['-f', `${key}=${value}`]);
    const answer: unknown = await gh(['api', '--method', method, path, ...fields], { timeout: 30_000 }).then(JSON.parse, (error: unknown) => {
        throw new Error(explain(error, what));
    });
    return isFields(answer) ? answer : {};
}

export function checkDraft({ repo, title, body, labels }: IssueDraft, own: string[]): IssueDraft {
    if (!own.includes(repo) || !REPO.test(repo)) throw new Error(t.git.youMayNotWrite);
    const short = String(title).replace(/\s+/g, ' ').trim();
    if (!short) throw new Error(t.git.aTitleIsMissing);
    if (short.length > MOST_TITLE) throw new Error(t.git.theTitleIsTooLong(MOST_TITLE));
    if (String(body).length > MOST_BODY) throw new Error(t.git.theDescriptionIsTooLong);
    return { repo, title: short, body: String(body).trim(), labels: labels.map(String) };
}

export async function createIssue({ repo, title, body, labels }: IssueDraft, login: string): Promise<GitHubIssue> {
    const made = await send('POST', `repos/${repo}/issues`, [['title', title], ['body', body], ...labels.map((label): [string, string] => ['labels[]', label])], t.git.notCreated);
    if (!Number.isInteger(made.number)) throw new Error(t.git.githubAnsweredUnexpectedlyCheckWhether);
    return { repo, number: Number(made.number), title: text(made.title), url: text(made.html_url), labels: readLabels({ nodes: made.labels }), author: login, milestone: '', comments: 0, createdAt: at(made.created_at), isMine: false, updatedAt: at(made.updated_at) };
}

/** Comments on issues and PRs take the same route. */
export async function addComment({ repo, number }: GitHubTask, body: string): Promise<TaskComment> {
    const words = String(body).trim();
    if (!words) throw new Error(t.git.theCommentIsEmpty);
    if (words.length > MOST_BODY) throw new Error(t.git.theCommentIsTooLong);
    const made = await send('POST', `repos/${repo}/issues/${number}/comments`, [['body', words]], t.git.notCommented);
    return { author: text(field(made.user, 'login')), text: readable(made.body), at: at(made.created_at) };
}

/** GitHub keeps PRs under the same numbers and would close them just the same. */
export async function checkIsIssue(repo: string, number: number): Promise<void> {
    if (!REPO.test(repo) || !Number.isInteger(number)) throw new Error(t.git.unknownIssue);
    const found: unknown = await gh(['api', `repos/${repo}/issues/${number}`], { timeout: 30_000 }).then(JSON.parse, (error: unknown) => {
        throw new Error(explain(error, t.git.notClosed));
    });
    if (field(found, 'number') !== number) throw new Error(t.git.githubAnsweredUnexpectedly);
    if (field(found, 'pull_request')) throw new Error(t.git.isAPullRequest(number));
}

const STATES: Record<IssueState, [string, string][]> = { open: [['state', 'open']], completed: [['state', 'closed'], ['state_reason', 'completed']], not_planned: [['state', 'closed'], ['state_reason', 'not_planned']] };

export async function setIssueState({ kind, repo, number }: GitHubTask, state: IssueState): Promise<void> {
    if (kind !== 'issue' || !Object.hasOwn(STATES, state)) throw new Error(t.git.thisOnlyWorksWithIssues);
    await send('PATCH', `repos/${repo}/issues/${number}`, STATES[state], state === 'open' ? t.git.notOpened : t.git.notClosed);
}

const STATUS_FIELD = 'field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name color } } }';

interface StatusField {
    id: string;
    options: { id: string; name: string; color: string }[];
}

function readStatusField(value: unknown): StatusField {
    const options = field(value, 'options');
    return { id: text(field(value, 'id')), options: (Array.isArray(options) ? options.filter(isFields) : []).map((option) => ({ id: text(option.id), name: text(option.name), color: boardColor(option.color) })) };
}

/** Which roadmaps an issue or PR is on, and with what status. */
export async function readTaskBoards({ repo, number }: GitHubTask): Promise<BoardPlace[]> {
    const [owner = '', name = ''] = repo.split('/');
    const part = `projectItems(first: 10) { nodes { id isArchived project { id title closed ${STATUS_FIELD} } fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { optionId } } } }`;
    const answer = await query(`query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issueOrPullRequest(number: $number) { ... on Issue { ${part} } ... on PullRequest { ${part} } } } }`, { owner, name }, { number });
    return nodes(field(field(field(answer, 'repository'), 'issueOrPullRequest'), 'projectItems')).flatMap((item): BoardPlace[] => {
        const status = readStatusField(field(item.project, 'field'));
        if (item.isArchived === true || field(item.project, 'closed') === true || !status.id) return [];
        return [{ board: text(field(item.project, 'id')), title: text(field(item.project, 'title')), item: text(item.id), option: text(field(item.fieldValueByName, 'optionId')), options: status.options }];
    });
}

/** The status has to be one the roadmap knows right now. */
export async function setBoardStatus({ board, item, option }: BoardWish): Promise<void> {
    if (![board, item, option].every((id) => NODE_ID.test(id))) throw new Error(t.git.unknownEntry);
    const status = readStatusField(field(field(await query(`query($id: ID!) { node(id: $id) { ... on ProjectV2 { ${STATUS_FIELD} } } }`, { id: board }), 'node'), 'field'));
    if (!status.options.some(({ id }) => id === option)) throw new Error(t.git.thisStatusNoLongerExists);
    const answer = await query('mutation($board: ID!, $item: ID!, $field: ID!, $option: String!) { updateProjectV2ItemFieldValue(input: { projectId: $board, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option } }) { projectV2Item { id } } }', { board, item, field: status.id, option });
    if (!field(field(answer, 'updateProjectV2ItemFieldValue'), 'projectV2Item')) throw new Error(t.git.githubDidNotChange);
}
