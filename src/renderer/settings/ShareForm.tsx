import { useEffect, useState } from 'react';
import type { FolderCheck, Share } from '../../shared/shares.ts';
import { WithheldList } from '../files/WithheldList.tsx';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { CheckInput } from '../ui/CheckInput.tsx';
import { t } from '../../texts/index.ts';

type Draft = Omit<Share, 'id'> & { id?: string };

/** Names what is private in the folder before anything is shared. Nothing of it is ticked beforehand. */
export function ShareForm({ deviceId, start, onDone }: { deviceId: string; start: Draft; onDone: () => void }) {
    const home = useStore((state) => state.data.home);
    const [draft, setDraft] = useState(start);
    const [excludes, setExcludes] = useState(start.excludes.join(', '));
    const [check, setCheck] = useState<FolderCheck>();
    useEffect(() => {
        void attempt(() => api.request('checkShare', start.folder)).then((found) => (found ? setCheck(found) : onDone()));
    }, [start.folder]);
    if (!check) return <Loading rows={3} />;
    const change = (part: Partial<Draft>) => setDraft({ ...draft, ...part });
    const include = (path: string, isOn: boolean) => change({ includes: isOn ? [...draft.includes, path] : draft.includes.filter((entry) => entry !== path) });
    const save = async () => {
        const words = excludes.split(',').map((word) => word.trim()).filter(Boolean);
        const isSaved = await attempt(() => api.request('saveShare', deviceId, { ...draft, excludes: words }).then(() => true));
        if (isSaved) onDone();
    };
    return (
        <div className="share-form">
            <p>
                <code title={check.folder}>{shortPath(check.folder, home)}</code> {t.shares.filesInside(check.files)}
            </p>
            <div className="chips">
                <label>
                    <CheckInput aria-label={t.shares.canRead} isOn={draft.canRead} onChange={(canRead) => change({ canRead })} /> {t.shares.canRead}
                </label>
                <label>
                    <CheckInput aria-label={t.shares.canWrite} isOn={draft.canWrite} onChange={(canWrite) => change({ canWrite })} /> {t.shares.canWrite}
                </label>
            </div>
            {check.private.length > 0 && (
                <div className="share-private">
                    <b>{t.shares.privateInside}</b>
                    {check.private.map((path) => (
                        <label key={path}>
                            <CheckInput aria-label={path || t.shares.wholeFolder} isOn={draft.includes.includes(path)} onChange={(isOn) => include(path, isOn)} /> <code>{path || t.shares.wholeFolder}</code>
                        </label>
                    ))}
                </div>
            )}
            <WithheldList files={check.withheld} />
            <label className="share-excludes">
                <span>{t.shares.excludes}</span>
                <input value={excludes} placeholder={t.shares.excludesNote} spellCheck={false} onChange={(event) => setExcludes(event.target.value)} />
            </label>
            <div className="chips">
                <Button icon="check" variant="primary" disabled={!draft.canRead && !draft.canWrite} onClick={() => void save()}>
                    {t.shares.save}
                </Button>
                <Button onClick={onDone}>{t.devices.cancel}</Button>
            </div>
        </div>
    );
}
