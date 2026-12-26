import { goBack, livingTrail } from '../lib/actions.ts';
import { useStore } from '../lib/store.ts';
import { viewName } from '../lib/view-name.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** On the left of the header: back to where one came from. Coming from the map, it is missing. */
export function BackButton({ isBeside }: { isBeside: boolean }) {
    const name = useStore((state) => {
        const last = livingTrail(state).at(-1);
        return last ? viewName(last, state.data) : '';
    });
    if (!name || isBeside) return null;
    return (
        <Button icon="back" className="back" title={t.panels.backToEsc(name)} onClick={goBack}>
            <span>{name}</span>
        </Button>
    );
}
