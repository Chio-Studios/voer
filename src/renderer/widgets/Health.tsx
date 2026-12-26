import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { ProblemList } from '../settings/ProblemList.tsx';
import { useEntry } from './entry.ts';
import { titleOf } from './kinds.ts';
import { Widget } from './Widget.tsx';
import { t } from '../../texts/index.ts';

export function Health() {
    const entry = useEntry();
    const amount = useStore((state) => state.data.problems.length);
    return (
        <Widget title={titleOf(entry)} fact={amount ? count(amount, t.widgets.problem, t.widgets.problems) : t.widgets.everythingIsRunning} isAlert={amount > 0}>
            <ProblemList />
        </Widget>
    );
}
