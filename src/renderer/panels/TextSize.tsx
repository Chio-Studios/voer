import type { Settings } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Meter } from '../map/Meter.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const save = (patch: Partial<Settings>) => void api.request('saveSettings', patch);

/** Two sizes: everything together, and the terminal once more on its own. */
export function TextSize() {
    const { textScale, terminalSize } = useStore((state) => state.data.settings);
    return (
        <div className="text-size">
            <Meter label={t.panels.interface} text={`${Math.round(textScale * 100)} %`} value={textScale} min={0.8} max={2} step={0.05} onChange={(value) => save({ textScale: value })} />
            <Meter label={t.panels.terminal} text={`${terminalSize} px`} value={terminalSize} min={9} max={28} step={1} onChange={(value) => save({ terminalSize: value })} />
            <Button icon="reload" onClick={() => save({ textScale: 1, terminalSize: 13 })}>
                {t.panels.normalSize}
            </Button>
        </div>
    );
}
