import { useEffect, useMemo, useState } from 'react';
import type { TrayItem, TrayView } from '../../shared/shares.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { parsePatch } from '../lib/diff.ts';
import { shortPath } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { Quiet } from '../widgets/Widget.tsx';
import { t } from '../../texts/index.ts';

function Patch({ patch, isBinary }: TrayView) {
    const lines = useMemo(() => parsePatch(patch), [patch]);
    if (lines.length === 0) return <p className="hint">{isBinary ? t.shares.noText : t.shares.noChange}</p>;
    return (
        <div className="file tray-patch scroll">
            {lines.map((line, index) => (
                <div key={index} className={`line ${line.kind}`}>
                    <i>{line.oldLine}</i>
                    <i>{line.newLine}</i>
                    <code>{line.text}</code>
                </div>
            ))}
        </div>
    );
}

/** The decision stands below the difference, so nobody agrees to something they have not had in front of them. */
function TrayRow({ item }: { item: TrayItem }) {
    const home = useStore((state) => state.data.home);
    const [isOpen, setOpen] = useState(false);
    const [view, setView] = useState<TrayView>();
    const [isBusy, setBusy] = useState(false);
    const load = () => attempt(() => api.request('trayView', item.id)).then(setView);
    useEffect(() => {
        if (isOpen) void load();
    }, [isOpen, item.id, item.state]);
    const accept = async () => {
        if (!view) return;
        setBusy(true);
        const isDone = await attempt(() => api.request('acceptFile', item.id, view.base).then(() => true));
        setBusy(false);
        // Only if it has changed in the meantime there is something to look at again.
        if (!isDone) void load();
    };
    const isOut = item.direction === 'out';
    const state = item.state ?? 'new';
    return (
        <li>
            <div className="tray-head">
                <div>
                    <b>{item.path}</b>
                    <p>
                        {isOut ? t.shares.waitsOut(item.deviceName, item.place) : t.shares.waitsIn(item.deviceName, shortPath(item.place, home))}
                        {item.by && `, ${t.shares.wantedBy(item.by)}`}
                    </p>
                </div>
                {item.isSteering && <em className="steers">{t.shares.steering}</em>}
                {!isOut && <em data-state={state}>{t.shares.states[state]}</em>}
                <Button icon="trash" disabled={isBusy} onClick={() => void attempt(() => api.request('discardFile', item.id))}>
                    {!isOut && state === 'different' ? t.shares.keep : t.shares.discard}
                </Button>
                <Button icon={isOpen ? 'up' : 'down'} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
                    {t.shares.look}
                </Button>
            </div>
            {isOpen && view && (
                <>
                    <Patch {...view} />
                    <div className="tray-decision">
                        <span>{view.isBlocked ? t.shares.blocked : view.isCut ? t.shares.cutNote : !isOut && state === 'different' && t.shares.backupNote}</span>
                        <Button icon={isOut ? 'send' : 'check'} variant="primary" disabled={isBusy || view.isBlocked} onClick={() => void accept()}>
                            {isOut ? t.shares.sendIt : state === 'different' ? t.shares.replace : t.shares.accept}
                        </Button>
                    </div>
                </>
            )}
        </li>
    );
}

export function TrayTab({ items }: { items: TrayItem[] }) {
    if (items.length === 0) return <Quiet>{t.shares.nothingWaits}</Quiet>;
    return (
        <ul className="tray-rows">
            {items.map((item) => (
                <TrayRow key={item.id} item={item} />
            ))}
        </ul>
    );
}
