import { openAllGitHub } from '../lib/actions.ts';
import { getState, setState, type MenuItem } from '../lib/store.ts';
import { isQuietUpdate, taskOrders } from '../lib/task-order.ts';
import { t } from '../../texts/index.ts';
import { getOptions, setOptions } from './options.ts';

export function taskMenuItems(): MenuItem[] {
    const { pulls, issues } = getState().data.github;
    const { taskOrder, showsUpdates } = getOptions();
    const updates = pulls.filter(isQuietUpdate).length;
    return [
        ...taskOrders().map(([order, label], index): MenuItem => ({ label, isChecked: order === taskOrder, run: () => setOptions({ taskOrder: order }), ...(index === 0 ? { heading: t.project.order } : {}) })),
        ...(updates > 0 || showsUpdates ? [{ label: t.project.automaticUpdates(updates), isChecked: showsUpdates, isSwitch: true, isNewGroup: true, run: () => setOptions({ showsUpdates: !showsUpdates }) }] : []),
        { label: t.project.showAllOf(pulls.length + issues.length), isNewGroup: true, run: openAllGitHub },
    ];
}

export const openTaskMenu = (x: number, y: number): void => setState({ menu: { x, y, title: 'GitHub', items: taskMenuItems() } });
