import { setState, useStore } from '../lib/store.ts';
import { useDevices } from '../lib/useLive.ts';
import { Button } from '../ui/Button.tsx';
import { openSettings } from './open.ts';
import { t } from '../../texts/index.ts';

function FilesHint() {
    const amount = useStore((state) => state.data.waitingFiles);
    if (amount === 0) return null;
    const label = t.shares.waitingHint(amount);
    return (
        <Button className="devices-hint" icon="folder" data-connected aria-label={label} title={label} onClick={() => setState({ overlay: 'files' })}>
            {amount}
        </Button>
    );
}

/** The devices themselves, and what waits for a decision between them. */
export function DevicesHints() {
    return (
        <>
            <FilesHint />
            <DevicesHint />
        </>
    );
}

/** Always visible while a port is open. */
function DevicesHint() {
    const state = useDevices();
    const operators = useStore((store) => store.data.operators);
    if (!state?.isOn) return null;
    if (operators.length > 0) {
        const who = [...new Set(operators.map(({ deviceName }) => deviceName))].join(', ');
        return (
            <Button className="devices-hint" icon="desktop" data-operated onClick={() => openSettings('devices')}>
                {t.devices.operatedHint(who)}
            </Button>
        );
    }
    const names = state.devices.filter((device) => device.state === 'connected').map((device) => device.name);
    const label = names.length > 0 ? t.devices.hintConnected(names.join(', ')) : t.devices.hintOn;
    return <Button className="devices-hint" icon="desktop" data-connected={names.length > 0 || undefined} aria-label={label} title={label} onClick={() => openSettings('devices')} />;
}
