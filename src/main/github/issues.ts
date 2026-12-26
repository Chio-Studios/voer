import type { ClosedIssue } from '../../shared/day.ts';
import type { GitHubLabel, NewIssue } from '../../shared/github.ts';
import { at, field, nodes, query, readLabels, REPO, text } from './github.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const PER_ROUND = 40;
const NEWEST = 10;

/** The most recently created issues per repo, open or not. Small enough to ask often. */
export async function readNewestIssues(names: string[]): Promise<Map<string, NewIssue[]>> {
    const wanted = [...new Set(names)].filter((name) => REPO.test(name));
    const found = new Map<string, NewIssue[]>();
    for (let start = 0; start < wanted.length; start += PER_ROUND) {
        const parts = wanted.slice(start, start + PER_ROUND).map((name, index) => {
            const [owner, repo] = name.split('/');
            return `r${index}: repository(owner: "${owner}", name: "${repo}") { nameWithOwner issues(first: ${NEWEST}, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { number title url state author { login } } } }`;
        });
        const answer = await query(`{ ${parts.join('\n')} }`);
        for (const repo of Object.values(answer).filter(isFields)) {
            const name = text(repo.nameWithOwner);
            found.set(name, nodes(repo.issues).map((node) => ({ repo: name, number: Number(node.number), title: text(node.title), url: text(node.url), author: text(field(node.author, 'login')), isOpen: node.state === 'OPEN' })));
        }
    }
    return found;
}

const MOST_CLOSED = 30;

/** What was closed since a point in time, the latest first. */
export async function readClosedIssues(names: string[], since: number): Promise<ClosedIssue[]> {
    const wanted = [...new Set(names)].filter((name) => REPO.test(name));
    const found: ClosedIssue[] = [];
    for (let start = 0; start < wanted.length; start += PER_ROUND) {
        const parts = wanted.slice(start, start + PER_ROUND).map((name, index) => {
            const [owner, repo] = name.split('/');
            return `r${index}: repository(owner: "${owner}", name: "${repo}") { nameWithOwner issues(states: CLOSED, first: ${MOST_CLOSED}, filterBy: {since: "${new Date(since).toISOString()}"}, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { number title url closedAt } } }`;
        });
        for (const repo of Object.values(await query(`{ ${parts.join('\n')} }`)).filter(isFields)) {
            found.push(...nodes(repo.issues).map((node) => ({ repo: text(repo.nameWithOwner), number: Number(node.number), title: text(node.title), url: text(node.url), closedAt: at(node.closedAt) })));
        }
    }
    return found.filter(({ closedAt }) => closedAt >= since).sort((a, b) => b.closedAt - a.closedAt);
}

/** Remembers the highest known number per repo, even across a restart. A repo that is new does not announce anything old. */
export class IssueWatch {
    private readonly path: string;
    private readonly highest: Map<string, number>;
    /** Created here in the app, the form already announces those itself. */
    private readonly own = new Set<string>();

    constructor(path: string) {
        this.path = path;
        const saved = readJson(path);
        this.highest = new Map(isFields(saved) ? Object.entries(saved).filter((entry): entry is [string, number] => typeof entry[1] === 'number') : []);
    }

    know(repo: string, number: number): void {
        this.own.add(`${repo}#${number}`);
    }

    /** New open issues since the last time, the oldest first. */
    check(found: Map<string, NewIssue[]>): NewIssue[] {
        const fresh: NewIssue[] = [];
        let hasChanged = false;
        for (const [repo, issues] of found) {
            const before = this.highest.get(repo);
            const newest = Math.max(before ?? 0, ...issues.map(({ number }) => number));
            if (newest === before) continue;
            this.highest.set(repo, newest);
            hasChanged = true;
            if (before !== undefined) fresh.push(...issues.filter(({ number, isOpen }) => isOpen && number > before && !this.own.has(`${repo}#${number}`)).reverse());
        }
        // First remember, then announce, otherwise everything would come again after a crash.
        if (hasChanged) this.save();
        return fresh;
    }

    /** After turning it off, only what comes after the next turning on counts. */
    forget(): void {
        if (this.highest.size === 0) return;
        this.highest.clear();
        this.save();
    }

    private save(): void {
        writeJson(this.path, Object.fromEntries(this.highest));
    }
}

const FEW = 3;

/** Several at once become one notification, otherwise half the screen is full. */
export function issueNotes(issues: NewIssue[]): { title: string; text: string; issue?: NewIssue }[] {
    if (issues.length > FEW) return [{ title: t.git.newIssues(issues.length), text: [...new Set(issues.map(({ repo }) => repo.split('/')[1]))].join(', ') }];
    return issues.map((issue) => ({ title: t.git.newIssueIn(issue.repo.split('/')[1] ?? issue.repo), text: `#${issue.number} ${issue.title}${issue.author ? t.git.by(issue.author) : ''}`, issue }));
}

export async function readRepoLabels(repo: string): Promise<GitHubLabel[]> {
    const [owner = '', name = ''] = repo.split('/');
    const answer = await query('query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { labels(first: 60, orderBy: {field: NAME, direction: ASC}) { nodes { name color } } } }', { owner, name });
    return readLabels(field(answer.repository, 'labels'));
}
