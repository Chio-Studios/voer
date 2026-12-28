import { useEffect, useRef } from 'react';
import { attempt, closeMaster } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { opposite } from '../lib/drawers.ts';
import { useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { setOptions, useOptions } from '../map/options.ts';
import { BackgroundShells } from '../panels/BackgroundShells.tsx';
import { ClaudeValues } from '../panels/ClaudeValues.tsx';
import { TerminalPanel } from '../panels/TerminalPanel.tsx';
import { RelayBar, RelayButton } from '../relay/RelayBar.tsx';
import { LoadedPromptChip } from '../handover/PromptChip.tsx';
import { MasterPreview } from './MasterPreview.tsx';
import { useMasterPreview } from './useMasterPreview.ts';
import { CloseButton } from '../ui/Button.tsx';
import { DrawerHandle, DrawerTools, usePin } from '../ui/Drawer.tsx';
import { useDrawerWidth } from '../ui/useDrawerWidth.ts';
import { t } from '../../texts/index.ts';

/** The master lies above whatever is open, or fixed beside it. It is an ordinary Claude window. */
export function MasterDrawer() {
    const { sessions, terminals } = useStore((state) => state.data);
    const drawer = useRef<HTMLElement>(null);
    const [isPinned, pin] = usePin('master');
    const terminal = terminals.find((entry) => entry.role === 'master');
    const status = useStore((state) => state.data.statuses.find((entry) => entry.sessionId === terminal?.sessionId));
    const { masterSide } = useOptions();
    const { width, handle } = useDrawerWidth('master', masterSide, drawer);
    const session = sessions.find((entry) => entry.id === terminal?.sessionId);
    const preview = useMasterPreview(terminal?.id);
    const isMissing = terminal === undefined;
    useEffect(() => {
        if (isMissing) void attempt(() => api.request('openMaster'));
    }, [isMissing]);
    return (
        <aside ref={drawer} className="drawer master" data-pinned={isPinned || undefined} data-side={masterSide} aria-label={t.panels.master} style={{ width }}>
            <DrawerHandle label={t.overview.widthOfTheMaster} {...handle} />
            <header>
                <i className="dot master-dot" />
                <h2>{t.overview.master}</h2>
                <span className="gap" />
                <DrawerTools
                    side={masterSide}
                    isPinned={isPinned}
                    onSide={() => setOptions({ masterSide: opposite(masterSide) })}
                    onPin={pin}
                    extra={{ label: t.overview.preview, icon: 'preview', isIconOnly: true, isOn: preview.isOpen, title: t.overview.pagesImagesAndSimulators, onToggle: preview.toggle }}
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
