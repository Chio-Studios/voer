import { useState } from 'react';
import { setState } from '../lib/store.ts';
import { useDevices } from '../lib/useLive.ts';
import { CloseButton } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Modal } from '../ui/Modal.tsx';
import { HistoryTab } from './HistoryTab.tsx';
import { TransferTab } from './TransferTab.tsx';
import { TrayTab } from './TrayTab.tsx';
import { useShares } from './useShares.ts';
import { t } from '../../texts/index.ts';

type Tab = 'transfer' | 'tray' | 'history';
const close = () => setState({ overlay: null });

/** Everything that goes from one device to the other: transfer it, decide about it, look it up. */
export function FilesModal() {
    const devices = useDevices();
    const shares = useShares();
    const [wanted, setWanted] = useState<Tab>();
    if (!devices || !shares) return null;
    const tab = wanted ?? (shares.tray.length > 0 ? 'tray' : 'transfer');
    return (
        <Modal label={t.shares.title} onClose={close}>
            <div className="modal files-between">
                <header>
                    <h2>{t.shares.title}</h2>
                    <Choice label={t.shares.title} value={tab} options={[['transfer', t.shares.transfer], ['tray', t.shares.waiting, shares.tray.length], ['history', t.shares.history]]} onChange={setWanted} />
                    <CloseButton autoFocus onClick={close} />
                </header>
                <div className="scroll">
                    {tab === 'transfer' && <TransferTab devices={devices.devices.filter(({ state }) => state === 'connected')} own={devices.name} onFetched={() => setWanted('tray')} />}
                    {tab === 'tray' && <TrayTab items={shares.tray} />}
                    {tab === 'history' && <HistoryTab log={shares.log} own={devices.name} />}
                </div>
            </div>
        </Modal>
    );
}
