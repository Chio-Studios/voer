import { useDevices } from '../lib/useLive.ts';
import { Button } from '../ui/Button.tsx';
import { openSettings } from './open.ts';
import { t } from '../../texts/index.ts';

/** Always visible while a port is open. */
export function DevicesHint() {
    const state = useDevices();
    if (!state?.isOn) return null;
    const names = state.devices.filter((device) => device.state === 'connected').map((device) => device.name);
    const label = names.length > 0 ? t.devices.hintConnected(names.join(', ')) : t.devices.hintOn;
    return <Button className="devices-hint" icon="desktop" data-connected={names.length > 0 || undefined} aria-label={label} title={label} onClick={() => openSettings('devices')} />;
}
