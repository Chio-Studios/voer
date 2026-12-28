import { useState } from 'react';
import type { Device } from '../../shared/devices.ts';
import type { DeviceShares as Shares, Share } from '../../shared/shares.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Field, Switch } from '../ui/Field.tsx';
import { ShareForm } from './ShareForm.tsx';
import { t } from '../../texts/index.ts';

const NOTHING: Shares = { folders: [], hasRules: false, isFree: false };
const fresh = (folder: string) => ({ folder, canRead: true, canWrite: false, includes: [], excludes: [] });

function ShareRow({ deviceId, share, onEdit }: { deviceId: string; share: Share; onEdit: () => void }) {
    const home = useStore((state) => state.data.home);
    const rights = [share.canRead && t.shares.canRead, share.canWrite && t.shares.canWrite].filter(Boolean).join(', ');
    return (
        <li>
            <code title={share.folder}>{shortPath(share.folder, home)}</code>
            <small>{[rights, ...share.includes.map((path) => path || t.shares.wholeFolder)].join(', ')}</small>
            <Button icon="edit" onClick={onEdit}>
                {t.shares.edit}
            </Button>
            <ConfirmButton icon="trash" label={t.shares.remove} onConfirm={() => void attempt(() => api.request('removeShare', deviceId, share.id))} />
        </li>
    );
}

/** Which folders one device may use. Separate from operating and from tasks. */
export function DeviceShares({ device, shares = NOTHING }: { device: Device; shares: Shares | undefined }) {
    const [draft, setDraft] = useState<Omit<Share, 'id'> & { id?: string }>();
    const add = async () => {
        const folder = await attempt(() => api.request('chooseFolder'));
        if (folder) setDraft(fresh(folder));
    };
    const set = (part: Partial<Pick<Shares, 'hasRules' | 'isFree'>>) => void attempt(() => api.request('setShares', device.id, part));
    return (
        <>
            <Field title={t.shares.shared(device.name)} note={[t.shares.sharedNote, device.mayOperate && t.shares.fullControl].filter(Boolean).join(' ')} isWide>
                <ul className="folder-list share-list">
                    {shares.folders.map((share) => (
                        <ShareRow key={share.id} deviceId={device.id} share={share} onEdit={() => setDraft(share)} />
                    ))}
                    {!draft && (
                        <li>
                            <Button icon="plus" onClick={() => void add()}>
                                {t.shares.addFolder}
                            </Button>
                        </li>
                    )}
                </ul>
                {draft && <ShareForm key={draft.folder} deviceId={device.id} start={draft} onDone={() => setDraft(undefined)} />}
            </Field>
            {shares.folders.some(({ canWrite }) => canWrite) && <Switch title={t.shares.isFree(device.name)} note={t.shares.isFreeNote} isOn={shares.isFree} onChange={(isFree) => set({ isFree })} />}
            <Switch title={t.shares.hasRules(device.name)} note={t.shares.hasRulesNote} isOn={shares.hasRules} onChange={(hasRules) => set({ hasRules })} />
        </>
    );
}
