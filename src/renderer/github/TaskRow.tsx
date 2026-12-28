import { memo } from 'react';
import type { GitHubLabel } from '../../shared/github.ts';
import type { MenuItem } from '../lib/store.ts';
import { age, when } from '../lib/format.ts';
import { checksText, shortRepo } from '../lib/github-text.ts';
import { isPull, type TaskEntry } from '../lib/task-order.ts';
import { openUrl, taskMenu } from '../lib/tasks.ts';
import { Button } from '../ui/Button.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { WatchButton } from '../watches/WatchButton.tsx';
import { reasonOf, toneOf } from './groups.ts';
import { ListRow } from './ListRow.tsx';
import { Labels, Tag, withTags } from './parts.tsx';
import { openMenu, toggleTask } from './rows.ts';
import { t } from '../../texts/index.ts';

export const taskOf = (entry: TaskEntry) => ({ kind: isPull(entry) ? ('pull' as const) : ('issue' as const), repo: entry.repo, number: entry.number, title: entry.title, url: entry.url });

interface TaskRowProps {
    entry: TaskEntry;
    color: string;
    isSelected: boolean;
    isFresh: boolean;
    /** Shows the project, in lists where it is not in the heading. */
    hasRepo?: boolean;
    /** Fields of a roadmap, for example priority. */
    tags?: GitHubLabel[];
    /** Status changes on a roadmap, they come along in the menu. */
    moves?: MenuItem[];
}

const NO_TAGS: GitHubLabel[] = [];

function Facts({ entry, isFresh, hasRepo, tags = NO_TAGS }: Pick<TaskRowProps, 'entry' | 'isFresh' | 'hasRepo' | 'tags'>) {
    const labels = withTags(tags, entry.labels).slice(0, 2);
    const reason = reasonOf(entry);
    const isRed = isPull(entry) && entry.checks === 'failed';
    return (
        <>
            {isFresh && <Tag color="var(--accent)">{t.project.new}</Tag>}
            {isPull(entry) && entry.isDraft && <span className="gh-row-note">{t.project.draft}</span>}
            {!reason && isRed && <span className="gh-row-note" data-tone="alert">{checksText('failed')}</span>}
            {labels.length > 0 && <span className="gh-row-labels"><Labels labels={labels} /></span>}
            {hasRepo && <span className="gh-row-note">{shortRepo(entry.repo)}</span>}
            {reason && <span className="gh-row-reason" data-tone={toneOf(entry)}>{reason}</span>}
            {!reason && <time>{age(entry.updatedAt)}</time>}
        </>
    );
}

export const TaskRow = memo(function TaskRow({ entry, color, isSelected, isFresh, hasRepo = false, tags = NO_TAGS, moves = [] }: TaskRowProps) {
    const task = taskOf(entry);
    const { repo, number, title, url } = entry;
    const name = `#${number} ${title}`;
    return (
        <ListRow
            id={url}
            icon={task.kind}
            color={color}
            title={title}
            hint={`${shortRepo(repo)} ${name}\n${t.project.lastChangedAt(when(entry.updatedAt))}, ${t.project.created(when(entry.createdAt))}`}
            facts={<Facts entry={entry} isFresh={isFresh} hasRepo={hasRepo} tags={tags} />}
            hasDetails
            isSelected={isSelected}
            onPress={() => toggleTask(url)}
            onMenu={(event) => openMenu(event, name, [...taskMenu(task), ...moves])}
            actions={
                <>
                    {isPull(entry) && <WatchButton target={{ kind: 'pull', repo, id: String(number) }} isRunning={entry.checks === 'running'} />}
                    {moves.length > 0 && <IconButton icon="swap" label={t.project.changeStatus} aria-haspopup="menu" onClick={(event) => openMenu(event, name, moves)} />}
                    <IconButton icon="browser" label={t.project.inTheBrowser} onClick={() => openUrl(url)} />
                    <Button icon="play" variant="primary" aria-haspopup="menu" onClick={(event) => openMenu(event, name, taskMenu(task))}>
                        {t.project.start}
                    </Button>
                </>
            }
        />
    );
});
