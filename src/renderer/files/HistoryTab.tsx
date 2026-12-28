import type { TransferEntry } from '../../shared/shares.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortPath, when } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Quiet } from '../widgets/Widget.tsx';
import { t } from '../../texts/index.ts';

const NAMED = 3;

/** On both devices: which way something went, what it was and who wanted it. */
export function HistoryTab({ log, own }: { log: TransferEntry[]; own: string }) {
    const home = useStore((state) => state.data.home);
    if (log.length === 0) return <Quiet>{t.shares.noHistory}</Quiet>;
    return (
        <ul className="tray-rows">
            {log.map((entry) => (
                <li key={entry.id} className="tray-head">
                    <div>
                        <b>{entry.direction === 'out' ? `${own} → ${entry.deviceName}` : `${entry.deviceName} → ${own}`}</b>
                        <p>
                            <code>{entry.files.slice(0, NAMED).join(', ')}</code> {entry.files.length > NAMED && t.shares.more(entry.files.length - NAMED)}
                        </p>
                        <p>{[entry.place === 'rules' ? t.shares.rules : entry.outcome === 'searched' ? `„${entry.place}“` : shortPath(entry.place, home), entry.by && t.shares.by(entry.by)].filter(Boolean).join(', ')}</p>
                    </div>
                    <em>{t.shares.outcomes[entry.outcome]}</em>
                    <time>{when(entry.at)}</time>
                    {entry.hasBackup && <ConfirmButton icon="back" label={t.shares.restore} onConfirm={() => void attempt(() => api.request('restoreFile', entry.id))} />}
                </li>
            ))}
        </ul>
    );
}
