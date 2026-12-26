import { useEffect, useState } from 'react';
import type { GitHubDetail, GitHubPull, GitHubTask, TaskComment } from '../../shared/github.ts';
import { api, errorText } from '../lib/api.ts';
import { count, when } from '../lib/format.ts';
import { checksText } from '../lib/github-text.ts';
import { Markdown } from '../lib/markdown.tsx';
import { openUrl } from '../lib/tasks.ts';
import { Tag } from './parts.tsx';
import { t } from '../../texts/index.ts';

const CHECK_COLORS: Record<GitHubPull['checks'], string> = { ok: 'var(--green)', failed: 'var(--alert)', running: 'var(--accent)', none: 'var(--fg3)' };

export function PullFacts({ pull }: { pull: GitHubPull }) {
    return (
        <>
            {pull.isDraft && <Tag color="var(--fg3)">{t.project.draft}</Tag>}
            {pull.checks !== 'none' && <Tag color={CHECK_COLORS[pull.checks]}>{checksText(pull.checks)}</Tag>}
            {pull.review === 'approved' && <Tag color="var(--green)">{t.project.approved}</Tag>}
            {pull.review === 'changes' && <Tag color="var(--alert)">{t.project.changesRequested}</Tag>}
            {pull.hasConflict && <Tag color="var(--alert)">{t.project.conflict}</Tag>}
            {pull.openThreads > 0 && <Tag color="var(--project-orange)">{count(pull.openThreads, t.project.commentOpen, t.project.commentsOpen)}</Tag>}
        </>
    );
}

/** Description and comments, only fetched when someone wants to see them. */
export function useTaskDetail({ kind, repo, number, title }: GitHubTask) {
    const [detail, setDetail] = useState<GitHubDetail>();
    const [error, setError] = useState('');
    useEffect(() => {
        let isCurrent = true;
        api.request('taskDetail', { kind, repo, number, title }).then(
            (next) => isCurrent && setDetail(next),
            (reason) => isCurrent && setError(errorText(reason)),
        );
        return () => {
            isCurrent = false;
        };
    }, [kind, repo, number, title]);
    const add = (comment: TaskComment) => setDetail((current) => current && { ...current, comments: [...current.comments, comment] });
    return { detail, error, add };
}

export function TaskText({ detail }: { detail: GitHubDetail }) {
    return (
        <>
            {detail.failedChecks.length > 0 && (
                <p className="task-failed">
                    <b>{t.project.redChecks}</b> {detail.failedChecks.join(', ')}
                </p>
            )}
            {detail.body ? <Markdown source={detail.body} onLink={openUrl} /> : <p className="quiet">{t.project.noDescription}</p>}
            {detail.comments.map(({ author, text, at }) => (
                <blockquote key={`${author}${at}`}>
                    <small>
                        <b>{author || t.project.deleted}</b> {when(at)}
                    </small>
                    <Markdown source={text} onLink={openUrl} />
                </blockquote>
            ))}
        </>
    );
}
