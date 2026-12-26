import type { IssueDraft } from '../../shared/github.ts';

const KEY = 'issue-draft';
const LAST = 'issue-repo';

const text = (value: unknown) => (typeof value === 'string' ? value : '');
export const emptyDraft = (repo: string): IssueDraft => ({ repo, title: '', body: '', labels: [] });

function load(): Partial<IssueDraft> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return typeof saved === 'object' && saved !== null ? saved : {};
    } catch {
        return {};
    }
}

/** A started draft keeps its repo, an empty one starts with the project of the open session. */
export function savedDraft(near: string): IssueDraft {
    const { repo, title, body, labels } = load();
    if (text(title) || text(body)) return { repo: text(repo), title: text(title), body: text(body), labels: Array.isArray(labels) ? labels.map(text).filter(Boolean) : [] };
    return emptyDraft(near || (localStorage.getItem(LAST) ?? ''));
}

export function keepDraft(draft: IssueDraft): void {
    localStorage.setItem(KEY, JSON.stringify(draft));
    if (draft.repo) localStorage.setItem(LAST, draft.repo);
}
