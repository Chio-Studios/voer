import { hasMainKey } from '../lib/keys.ts';
import { useEffect, useState } from 'react';
import type { DetachableKind } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { keepDetail, setState, useStore } from '../lib/store.ts';
import { DiffPanel } from '../panels/DiffPanel.tsx';
import { PANEL_NAMES } from '../panels/PanelButtons.tsx';
import { PreviewPanel } from '../panels/PreviewPanel.tsx';
import { useAppearance } from '../workspace/useAppearance.ts';
import { useWindowTitle } from '../workspace/useWindowTitle.ts';
import { useWorkspace } from '../workspace/useWorkspace.ts';
import { t } from '../../texts/index.ts';

const NO_PORTS: number[] = [];

export function Detached({ kind }: { kind: DetachableKind }) {
    const language = useStore((state) => state.data.speech.language);
    return <DetachedView key={language} kind={kind} />;
}

/** Diff or preview in a window of its own. It always shows what is open in the main window. */
function DetachedView({ kind }: { kind: DetachableKind }) {
    const view = useStore((state) => state.view);
    const { terminal, sessionId, repos, home, pages, send } = useWorkspace(view);
    useAppearance();
    const detail = useStore((state) => (sessionId ? state.details[sessionId] : undefined));
    const [wanted, setWanted] = useState<{ url: string; at: number; viewId: string }>();
    const name = useWindowTitle(PANEL_NAMES[kind], view);

    useEffect(() => {
        const stops = [api.on('follow', (next) => setState({ view: next })), api.on('openPage', setWanted)];
        void api.request('followed').then((next) => setState({ view: next }));
        const onKey = (event: KeyboardEvent) => {
            if (hasMainKey(event) && event.key === 'w') window.close();
        };
        addEventListener('keydown', onKey);
        return () => {
            for (const stop of stops) stop();
            removeEventListener('keydown', onKey);
        };
    }, []);
    useEffect(() => {
        if (sessionId) void api.request('sessionDetail', sessionId).then((next) => next && keepDetail(next));
    }, [sessionId]);

    return (
        <>
            <header className="topbar slim">
                <b>{name || t.panels.nothingOpenYet}</b>
            </header>
            <main className="detached">
                {/* One key per window, so that comments and page don't slip into the next session. */}
                {kind === 'diff' ? <DiffPanel key={view?.id} repos={repos} sessionId={sessionId} isActive {...send} /> : <PreviewPanel key={view?.id} terminalId={terminal?.id} repos={repos} home={home} sessionId={sessionId} ports={detail?.ports ?? NO_PORTS} pages={pages} wanted={wanted?.viewId === view?.id ? wanted : undefined} {...send} />}
            </main>
        </>
    );
}
