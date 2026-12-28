import { hasMainKey } from '../lib/keys.ts';
import { useEffect, useState } from 'react';
import type { BoardPlace, GitHubTask, IssueState, TaskComment } from '../../shared/github.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { keepsIssuesOpen } from '../../shared/approvals.ts';
import { notice, useStore } from '../lib/store.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Button } from '../ui/Button.tsx';
import { Select } from '../ui/Select.tsx';
import { t } from '../../texts/index.ts';

/** Started comments, so that nothing gets lost when collapsing. */
const drafts = new Map<string, string>();

/** The status on every roadmap this entry is on. Without permission for roadmaps the row is simply missing. */
export function BoardStatus({ task, onMoved }: { task: GitHubTask; onMoved?: ((place: BoardPlace) => void) | undefined }) {
    const { kind, repo, number, title } = task;
    const [places, setPlaces] = useState<BoardPlace[]>([]);
    const [isSaving, setSaving] = useState(false);
    useEffect(() => {
        let isCurrent = true;
        void api.request('taskBoards', { kind, repo, number, title }).then(
            (found) => isCurrent && setPlaces(found),
            () => undefined,
        );
        return () => {
            isCurrent = false;
        };
    }, [kind, repo, number, title]);
    const move = async (place: BoardPlace, option: string) => {
        setSaving(true);
        const { board, item } = place;
        const isDone = await attempt(() => api.request('setBoardStatus', { board, item, option }).then(() => true));
        setSaving(false);
        if (!isDone) return;
        setPlaces((current) => current.map((entry) => (entry.item === item ? { ...entry, option } : entry)));
        onMoved?.({ ...place, option });
        notice(t.project.isNowIn2(number, place.options.find(({ id }) => id === option)?.name ?? ''));
    };
    return places.map((place) => (
        <label key={place.item} className="board-status">
            {place.title}
            <Select value={place.option} disabled={isSaving} empty={place.option ? undefined : t.project.noStatus} options={place.options.map(({ id, name }) => ({ value: id, label: name }))} onChange={(option) => void move(place, option)} />
        </label>
    ));
}

/** Comment, and close with issues, on request both in one. */
export function CommentForm({ task, onComment }: { task: GitHubTask; onComment: (comment: TaskComment) => void }) {
    const key = `${task.repo}#${task.number}`;
    const [text, setText] = useState(() => drafts.get(key) ?? '');
    const [isSending, setSending] = useState(false);
    const isKeptOpen = useStore((state) => keepsIssuesOpen(state.data.settings.keepIssuesOpen, task.repo));
    const hasText = text.trim() !== '';
    const write = (next: string) => {
        setText(next);
        if (next) drafts.set(key, next);
        else drafts.delete(key);
    };
    const comment = async () => {
        const made = await attempt(() => api.request('addComment', task, text));
        if (!made) return false;
        write('');
        onComment(made);
        return true;
    };
    const send = async () => {
        if (!hasText || isSending) return;
        setSending(true);
        if (await comment()) notice(t.project.commentOnSent(task.number));
        setSending(false);
    };
    const close = async (state: IssueState) => {
        setSending(true);
        // If the comment did not go through, the issue stays open, otherwise the reason would be missing.
        const isDone = (!hasText || (await comment())) && (await attempt(() => api.request('setIssueState', task, state).then(() => true)));
        setSending(false);
        if (isDone) notice(t.project.issueClosed(task.number));
    };
    return (
        <form
            className="comment-form"
            onSubmit={(event) => {
                event.preventDefault();
                void send();
            }}
            onKeyDown={(event) => {
                if (event.key !== 'Enter' || !hasMainKey(event)) return;
                event.preventDefault();
                void send();
            }}
        >
            <textarea aria-label={t.project.comment2} className="scroll" rows={2} placeholder={t.project.commentMarkdownWorksEnterSends} disabled={isSending} value={text} onChange={(event) => write(event.target.value)} />
            <div className="chips">
                <Button icon="send" type="submit" variant="primary" disabled={!hasText || isSending}>
                    {isSending ? t.project.oneMoment : t.project.comment}
                </Button>
                {task.kind === 'issue' && !isKeptOpen && (
                    <>
                        <ConfirmButton icon="check" label={hasText ? t.project.commentAndCloseIssue : t.project.closeIssue} isBusy={isSending} onConfirm={() => void close('completed')} />
                        <ConfirmButton icon="skip" label={t.project.notPlanned} isBusy={isSending} onConfirm={() => void close('not_planned')} />
                    </>
                )}
            </div>
        </form>
    );
}
