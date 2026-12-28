import { gigabytes } from '../lib/format.ts';
import type { PanelKind } from '../../shared/types.ts';
import { setState, useStore } from '../lib/store.ts';
import { PanelToggles, type SharedSide } from './PanelButtons.tsx';
import { Popover } from '../ui/Popover.tsx';
import { TextSize } from './TextSize.tsx';
import { useFold } from './useFold.ts';
import { BesideButton } from './ViewTools.tsx';
import { ZoomOut } from './ZoomOut.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const LOW_DISK = 40e9;
const FOLD_STAGES = 1;

/** The bar below all parts: what is visible, how large the text is and the way back to the map. What belongs to the session is at the Claude window. */
export function StatusBar({ isBeside, shared, kinds }: { isBeside: boolean; shared: SharedSide | undefined; kinds?: PanelKind[] }) {
    const low = useStore((state) => state.data.system?.disks.find(({ free }) => free > 0 && free < LOW_DISK));
    const bar = useFold(FOLD_STAGES);
    const leave = isBeside ? (
        <Button icon="columns" onClick={() => setState({ beside: null })}>
            {t.panels.showOnlyTheLeft}
        </Button>
    ) : (
        <>
            <BesideButton />
            <ZoomOut />
        </>
    );
    return (
        <footer ref={bar} className="statusbar" aria-label={t.panels.partsAndView}>
            <div className="statusbar-side">
                {low && (
                    <Button icon="trash" className="behind" onClick={() => setState({ overlay: 'cleanup' })}>
                        {low.name && `${low.name} `}
                        {t.panels.diskFree(gigabytes(low.free))}
                    </Button>
                )}
                <span className="wide-tools">
                    <span className="bar-label">{t.panels.view2}</span>
                    <PanelToggles shared={shared} kinds={kinds} />
                    <Popover label="Aa" isSmall>
                        <TextSize />
                    </Popover>
                    {leave}
                </span>
                <Popover className="narrow-tools" title={t.panels.partsOfTheWindowText} icon="settings" label={t.panels.view} isSmall>
                    <div className="fold-list">
                        <PanelToggles shared={shared} kinds={kinds} />
                        <TextSize />
                        {leave}
                    </div>
                </Popover>
            </div>
        </footer>
    );
}
