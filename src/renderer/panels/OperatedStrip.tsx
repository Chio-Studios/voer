import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** Says that another device has this window open, and ends it at once if that is not wanted. */
export function OperatedStrip({ terminalId }: { terminalId: string }) {
    const all = useStore((state) => state.data.operators);
    const operators = all.filter((operator) => operator.terminalId === terminalId);
    if (operators.length === 0) return null;
    const stop = () => void attempt(() => Promise.all(operators.map(({ deviceId }) => api.request('allowOperating', deviceId, false))));
    return (
        <div className="strip operated" role="status">
            <span>{t.devices.operatedBy(operators.map(({ deviceName }) => deviceName).join(', '))}</span>
            <Button icon="lock" onClick={stop}>
                {t.devices.stopOperating}
            </Button>
        </div>
    );
}
