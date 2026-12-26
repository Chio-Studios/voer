import { useEffect, useState } from 'react';
import type { CleanupItem } from '../../shared/system.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { gigabytes } from '../lib/format.ts';
import { notice } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

/** Shows what can be deleted safely. Nothing is preselected, deletion only happens after confirming. */
export function CleanupList() {
    const [items, setItems] = useState<CleanupItem[]>();
    const [chosen, setChosen] = useState<Set<string>>(new Set());
    const [isAsking, setAsking] = useState(false);
    const [working, setWorking] = useState('');
    const search = () => {
        setItems(undefined);
        setChosen(new Set());
        void attempt(() => api.request('findCleanup')).then((found) => setItems(found ?? []));
    };
    useEffect(search, []);
    useEffect(() => {
        if (!isAsking) return;
        const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setAsking(false);
        addEventListener('keydown', onKey, true);
        return () => removeEventListener('keydown', onKey, true);
    }, [isAsking]);
    const flip = (id: string) => {
        const next = new Set(chosen);
        if (!next.delete(id)) next.add(id);
        setChosen(next);
        setAsking(false);
    };
    const free = (items ?? []).filter((item) => !item.blocked);
    const blocked = (items ?? []).filter((item) => item.blocked);
    const selected = (items ?? []).filter((item) => chosen.has(item.id));
    const sum = selected.reduce((total, item) => total + item.size, 0);
    const remove = async () => {
        setAsking(false);
        let freed = 0;
        for (const item of selected) {
            setWorking(item.title);
            const size = await attempt(() => api.request('removeCleanup', item.id));
            if (size === undefined) continue;
            freed += size;
            setItems((current) => current?.filter((entry) => entry.id !== item.id));
            setChosen((current) => new Set([...current].filter((id) => id !== item.id)));
        }
        setWorking('');
        if (freed > 0) notice(t.overview.aboutFreed(gigabytes(freed)));
    };
    return (
        <div className="cleanup" data-asking={isAsking || undefined}>
            <p>{t.overview.thisOnlyListsWhatRebuilds}</p>
            <ul className="scroll">
                {!items && <li className="quiet">{t.overview.searchingWithManyProjects}</li>}
                {items && free.length === 0 && <li className="quiet">{t.overview.nothingOver100Mb}</li>}
                {free.map(({ id, title, note, size }) => (
                    <li key={id}>
                        <label>
                            <input type="checkbox" checked={chosen.has(id)} disabled={working !== ''} onChange={() => flip(id)} />
                            <span>
                                <b>{title}</b>
                                <small>{note}</small>
                            </span>
                            <em>{gigabytes(size)}</em>
                        </label>
                    </li>
                ))}
                {blocked.length > 0 && (
                    <li>
                        <details>
                            <summary>
                                <span>{blocked.length} {t.overview.lockedSomeoneIsWorkingThere}</span>
                                <em>{gigabytes(blocked.reduce((total, item) => total + item.size, 0))}</em>
                            </summary>
                            {blocked.map(({ id, title, blocked: reason, size }) => (
                                <div key={id} className="cleanup-blocked">
                                    <span>
                                        <b>{title}</b>
                                        <small>{reason}</small>
                                    </span>
                                    <em>{gigabytes(size)}</em>
                                </div>
                            ))}
                        </details>
                    </li>
                )}
            </ul>
            <footer>
                {working ? (
                    <span>{t.overview.deleting} {working}</span>
                ) : isAsking ? (
                    <>
                        <span>
                            {selected.length === 1 ? t.overview.oneItem : t.overview.items(selected.length)} {t.overview.forGoodYouCantGet}
                        </span>
                        <Button icon="trash" variant="danger" onClick={() => void remove()}>
                            {t.overview.yesDelete}
                        </Button>
                        <Button autoFocus onClick={() => setAsking(false)}>
                            {t.overview.cancel}
                        </Button>
                    </>
                ) : (
                    <>
                        <Button icon="trash" variant="primary" disabled={selected.length === 0} onClick={() => setAsking(true)}>
                            {selected.length === 0 ? t.overview.delete2 : t.overview.delete(gigabytes(sum))}
                        </Button>
                        <Button icon="reload" disabled={!items} onClick={search}>
                            {t.overview.searchAgain}
                        </Button>
                    </>
                )}
            </footer>
        </div>
    );
}
