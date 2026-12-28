import type { KeyboardEvent } from 'react';
import { setState, useStore } from '../lib/store.ts';
import { taskFilters, taskOrders } from '../lib/task-order.ts';
import { openUrl } from '../lib/tasks.ts';
import { getOptions, setOptions, useOptions } from '../map/options.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { Select } from '../ui/Select.tsx';
import { openMenu } from './rows.ts';
import { t } from '../../texts/index.ts';

/** A roadmap carries no dates, without a matching order it stays the way GitHub delivers it. */
function ordersFor(isBoard: boolean) {
    const { taskOrder } = getOptions();
    const current = isBoard && taskOrder === 'updated' ? 'important' : taskOrder;
    return taskOrders()
        .filter(([order]) => !isBoard || order !== 'updated')
        .map(([order, label]) => ({ label: isBoard && order === 'important' ? t.project.asOnGithub : label, isChecked: order === current, run: () => setOptions({ taskOrder: order }) }));
}

/** Search, selection and order. */
export function FindBar({ board, onBoard }: { board: string; onBoard: (id: string) => void }) {
    const tab = useStore((state) => state.gitHubTab);
    const filter = useStore((state) => state.gitHubFilter);
    const boards = useStore((state) => state.data.github.boards);
    const { taskFilter } = useOptions();
    const write = (gitHubFilter: string) => setState({ gitHubFilter });
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || !filter) return;
        event.preventDefault();
        event.stopPropagation();
        write('');
    };
    const chosen = boards.find(({ id }) => id === board);
    return (
        <div className="gh-find">
            <label>
                <Icon name="search" />
                <input type="search" aria-label={t.project.filter} placeholder={t.project.titleProjectLabel} value={filter} onChange={(event) => write(event.target.value)} onKeyDown={onKeyDown} />
            </label>
            {tab === 'tasks' && <Select aria-label={t.project.show} value={taskFilter} options={taskFilters().map(([value, label]) => ({ value, label }))} onChange={(next) => setOptions({ taskFilter: next })} />}
            {tab === 'roadmap' && chosen && (
                <>
                    <Select aria-label={t.project.roadmap} value={board} options={boards.map(({ id, title }) => ({ value: id, label: title }))} onChange={onBoard} />
                    <IconButton icon="browser" label={t.project.inTheBrowser} onClick={() => openUrl(chosen.url)} />
                </>
            )}
            {tab !== 'builds' && <IconButton icon="sort" label={t.project.sort} aria-haspopup="menu" onClick={(event) => openMenu(event, t.project.sort, ordersFor(tab === 'roadmap'))} />}
        </div>
    );
}
