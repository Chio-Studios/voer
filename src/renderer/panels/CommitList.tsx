import { useCallback, useEffect, useRef, useState } from 'react';
import type { CommitList as Commits, ListedCommit } from '../../shared/types.ts';
import { errorText } from '../lib/api.ts';
import { useWorkSource } from '../lib/work-source.ts';
import { count, when } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Empty } from './Panel.tsx';
import { t } from '../../texts/index.ts';

const REFRESH = 4000;
export const COMMITS_AT_ONCE = 50;

function hintOf({ kind, total }: Commits): string {
    if (kind === 'unpushed') return count(total, t.panels.commitNotPushed, t.panels.commitsNotPushed);
    return kind === 'pushed' ? t.panels.everythingIsPushed : t.panels.nothingToCompareWith;
}

function CommitRow({ commit, isOpened, onShow }: { commit: ListedCommit; isOpened: boolean; onShow: () => void }) {
    const { sha, subject, author, at, isMerge } = commit;
    const row = useRef<HTMLLIElement>(null);
    useEffect(() => {
        if (isOpened) row.current?.scrollIntoView({ block: 'center' });
    }, []);
    return (
        <li ref={row}>
            <Button aria-current={isOpened || undefined} title={t.project.showsWhatChanged(subject)} onClick={onShow}>
                <b>{subject}</b>
                <small>
                    {isMerge && (
                        <em>
                            <Icon name="branch" /> {t.panels.merge}
                        </em>
                    )}
                    <code>{sha.slice(0, 7)}</code>
                    <span>{author}</span>
                    <time>{when(at)}</time>
                </small>
            </Button>
        </li>
    );
}

interface CommitListProps {
    repo: string;
    isActive: boolean;
    /** How many to load. It stays with the parent, so that the list is as long as before when coming back. */
    amount: number;
    /** The one that was just open. */
    opened: string;
    onMore: () => void;
    onShow: (sha: string) => void;
}

/** What the current state is made of: the commits that are not pushed, otherwise the latest ones. */
export function CommitList({ repo, isActive, amount, opened, onMore, onShow }: CommitListProps) {
    const [list, setList] = useState<Commits>();
    const [error, setError] = useState('');
    const source = useWorkSource();
    const load = useCallback(
        async (isCurrent: () => boolean) => {
            try {
                const next = await source.commits(repo, amount);
                if (!isCurrent()) return;
                setList((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
                setError('');
            } catch (reason) {
                if (isCurrent()) setError(errorText(reason));
            }
        },
        [repo, amount, source],
    );
    useEffect(() => {
        if (!isActive) return;
        let isMounted = true;
        const run = () => void load(() => isMounted);
        run();
        const timer = setInterval(run, REFRESH);
        return () => {
            isMounted = false;
            clearInterval(timer);
        };
    }, [load, isActive]);

    if (error) return <Empty>{error}</Empty>;
    if (!list) return <Loading rows={6} />;
    if (list.commits.length === 0) return <Empty>{t.panels.noCommitsYet}</Empty>;
    const hidden = list.total - list.commits.length;
    return (
        <>
            <div className="diff-title">{hintOf(list)}</div>
            <div className="diff-content scroll">
                <ul className="commits">
                    {list.commits.map((commit) => (
                        <CommitRow key={commit.sha} commit={commit} isOpened={commit.sha === opened} onShow={() => onShow(commit.sha)} />
                    ))}
                </ul>
                {hidden > 0 && (
                    <Button variant="more" onClick={onMore}>
                        {t.panels.moreCommits(Math.min(hidden, COMMITS_AT_ONCE))}
                    </Button>
                )}
            </div>
        </>
    );
}
