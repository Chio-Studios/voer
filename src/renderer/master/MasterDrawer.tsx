import { useEffect, useState } from 'react';
import { attempt, closeMaster, isMasterPinned, pinMaster } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { setOptions, useOptions } from '../map/options.ts';
import { BackgroundShells } from '../panels/BackgroundShells.tsx';
import { ClaudeValues } from '../panels/ClaudeValues.tsx';
import { TerminalPanel } from '../panels/TerminalPanel.tsx';
import { RelayBar, RelayButton } from '../relay/RelayBar.tsx';
import { LoadedPromptChip } from '../handover/PromptChip.tsx';
import { MasterPreview } from './MasterPreview.tsx';
import { useDrawerWidth } from './useDrawerWidth.ts';
import { useMasterPreview } from './useMasterPreview.ts';
import { CloseButton } from '../ui/Button.tsx';
import { Toggles } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

/** The master lies above whatever is open, or fixed beside it. It is an ordinary Claude window. */
export function MasterDrawer() {
    const { sessions, terminals } = useStore((state) => state.data);
    const [isPinned, setPinned] = useState(isMasterPinned);
    const terminal = terminals.find((entry) => entry.role === 'master');
    const status = useStore((state) => state.data.statuses.find((entry) => entry.sessionId === terminal?.sessionId));
    const { masterSide } = useOptions();
    const isRight = masterSide === 'right';
    const { width, handle } = useDrawerWidth(masterSide);
    const session = sessions.find((entry) => entry.id === terminal?.sessionId);
    const preview = useMasterPreview(terminal?.id);
    const isMissing = terminal === undefined;
    useEffect(() => {
        if (isMissing) void attempt(() => api.request('openMaster'));
    }, [isMissing]);
    const pin = () => {
        pinMaster(!isPinned);
        setPinned(!isPinned);
    };
    const toggles = { preview: preview.toggle, side: () => setOptions({ masterSide: isRight ? 'left' : 'right' }), pin };
    return (
        <aside className="master" data-pinned={isPinned || undefined} data-side={masterSide} aria-label={t.panels.master} style={{ width }}>
            <div className="master-handle" role="separator" aria-orientation="vertical" aria-label={t.overview.widthOfTheMaster} title={t.overview.dragToChangeTheWidth} tabIndex={0} {...handle} />
            <header>
                <i className="dot master-dot" />
                <h2>{t.overview.master}</h2>
                <span className="gap" />
                <Toggles
                    options={[
                        { key: 'preview', label: t.overview.preview, icon: 'preview', isIconOnly: true, isOn: preview.isOpen, title: t.overview.pagesImagesAndSimulators },
                        { key: 'side', label: t.overview.onTheRight, icon: 'sideRight', isIconOnly: true, isOn: isRight, title: isRight ? t.overview.thenOnTheLeft : t.overview.thenOnTheRight },
                        { key: 'pin', label: isPinned ? t.overview.unpin : t.overview.pin, icon: 'pin', isIconOnly: true, isOn: isPinned, title: isPinned ? t.overview.thenLiesOnTop : t.overview.fixedBesideInstead },
                    ]}
                    onToggle={(key) => toggles[key]()}
                />
                <CloseButton className="panel-icon" aria-label={t.overview.closeMaster} title={t.overview.lItKeepsRunning} onClick={closeMaster} />
            </header>
            {terminal && <TerminalPanel terminal={terminal} detail={null} isActive hasHeader={false} />}
            <footer className="claude-bar" aria-label={t.overview.statusOfTheMaster}>
                <RelayBar terminal={terminal} />
                <div className="claude-tools">
                    {session && <LoadedPromptChip sessionId={session.id} stamp={session.messageCount} />}
                    <RelayButton terminal={terminal} />
                    <BackgroundShells sessionId={terminal?.sessionId} onOpenPort={(port) => openUrl(`http://localhost:${port}/`)} />
                </div>
                {status ? <ClaudeValues status={status} /> : <p className="faint">{t.overview.contextAndLimitsAppearAfter}</p>}
            </footer>
            {terminal && preview.isOpen && <MasterPreview terminal={terminal} onClose={preview.close} />}
        </aside>
    );
}
