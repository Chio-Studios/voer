import { setState, useStore } from '../lib/store.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { ZoomOut } from './ZoomOut.tsx';
import { t } from '../../texts/index.ts';

/** Opens the search, the choice opens to the right. */
export function BesideButton() {
    const isAlone = useStore((state) => state.beside === null);
    if (!isAlone) return null;
    return (
        <Button icon="columns" title={t.panels.openSomethingElseBeside} onClick={() => setState({ overlay: 'beside' })}>
            {t.panels.beside}
        </Button>
    );
}

/** On the right of the header of every large view: put something beside it and the way back. */
export function ViewTools({ isBeside }: { isBeside: boolean }) {
    if (isBeside) return <CloseButton className="panel-icon" title={t.panels.showOnlyTheLeft} aria-label={t.panels.closeTheRightView} onClick={() => setState({ beside: null })} />;
    return (
        <>
            <BesideButton />
            <ZoomOut />
        </>
    );
}
