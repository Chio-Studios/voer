import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { DetachableKind, OpenTerminal, SessionDetail, SessionSummary, View } from '../../shared/types.ts';
import { showShell } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { keepPreviewPlace, previewPlace } from '../lib/preview-memory.ts';
import { keepDetail, useStore } from '../lib/store.ts';
import { workersOf } from '../lib/team.ts';
import { ChatPanel } from '../panels/ChatPanel.tsx';
import { ClaudeBar } from '../panels/ClaudeBar.tsx';
import { DiffPanel } from '../panels/DiffPanel.tsx';
import { SharedSideContext, type SharedSide } from '../panels/PanelButtons.tsx';
import { Empty } from '../panels/Panel.tsx';
import { PreviewPanel } from '../panels/PreviewPanel.tsx';
import { StatusBar } from '../panels/StatusBar.tsx';
import { StepsPanel } from '../panels/StepsPanel.tsx';
import { TerminalPanel } from '../panels/TerminalPanel.tsx';
import { Columns } from '../workspace/Columns.tsx';
import { useWidth } from '../workspace/useWidth.ts';
import { useWorkspace } from '../workspace/useWorkspace.ts';
import { Icon } from '../ui/Icon.tsx';
import { Choice } from '../ui/Choice.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

/** From here on diff and preview have room next to each other, below that they share a column. */
const BOTH = 2200;
const STEPS_BESIDE_TWO = 1150;
const STEPS_BESIDE_ONE = 820;
const NONE: never[] = [];

/** Follows the session as long as it is visible; in the background the last state stays. */
function useDetail(sessionId: string | undefined, isActive: boolean): SessionDetail | null {
    const current = useStore((state) => (sessionId ? state.details[sessionId] : undefined));
    const last = useRef<SessionDetail>(undefined);
    // A new session only has its transcript file after the first message, then it is requested again.
    const hasTranscript = useStore((state) => state.data.sessions.some((session) => session.id === sessionId && (session.toolCount > 0 || session.lastText !== '')));
    useEffect(() => {
        if (!isActive || !sessionId) return;
        void api.request('sessionDetail', sessionId).then((detail) => detail && keepDetail(detail));
    }, [sessionId, isActive, hasTranscript]);
    if (current) last.current = current;
    return last.current?.id === sessionId ? (last.current ?? null) : null;
}

/** Diff and preview in one column, switched in the bar at the bottom. Both stay alive, otherwise the page would be new after every switch. */
function Stack({ kinds, side, children }: { kinds: DetachableKind[]; side: DetachableKind; children: (kind: DetachableKind) => ReactNode }) {
    return (
        <div className="stack">
            {kinds.map((kind) => (
                <div key={kind} hidden={kind !== side}>
                    {children(kind)}
                </div>
            ))}
        </div>
    );
}

interface ClaudeWindowProps {
    terminal: OpenTerminal | undefined;
    session: SessionSummary | undefined;
    detail: SessionDetail | null;
    repos: string[];
    isActive: boolean;
    onOpenPort: (port: number) => void;
}

function ClaudeWindow({ terminal, session, detail, repos, isActive, onOpenPort }: ClaudeWindowProps) {
    const inside = useStore((state) => state.data.terminals.find((entry) => entry.belongsTo === terminal?.id && terminal !== undefined));
    const isShell = useStore((state) => terminal !== undefined && state.shells.includes(terminal.id)) && inside !== undefined;
    const shown = isShell ? inside : terminal;
    const heading = terminal?.kind === 'claude' && (
        <Choice
            label={t.panels.whatRunsInTheWindow}
            value={isShell ? 'shell' : 'claude'}
            options={[
                [
                    'claude',
                    <>
                        {isShell ? session ? <StateSign state={session.state} steps={session.toolCount} /> : <i className="dot" /> : <Icon name="chat" />}
                        {t.panels.claudeCode}
                    </>,
                ],
                ['shell', <><Icon name="terminal" />{t.panels.terminal}</>],
            ]}
            onChange={(kind) => void showShell(terminal.id, kind === 'shell')}
        />
    );
    return (
        <div className="claude-window">
            {shown ? <TerminalPanel key={shown.id} terminal={shown} detail={isShell ? null : detail} isActive={isActive} heading={heading || undefined} /> : session ? <ChatPanel session={session} detail={detail} /> : <Empty>{t.panels.notFound}</Empty>}
            <ClaudeBar terminal={terminal} session={session} detail={detail} repos={repos} onOpenPort={onOpenPort} />
        </div>
    );
}

/** The workplace of a session. Which parts are visible is up to the person, how they stand is up to the width. */
export function SessionView({ view, isActive, isBeside = false }: { view: View; isActive: boolean; isBeside?: boolean }) {
    const { terminal, session, sessionId, repos, home, pages, send } = useWorkspace(view);
    const { panels, detached } = useStore((state) => state.data.settings);
    const detail = useDetail(sessionId, isActive);
    const [box, width] = useWidth<HTMLDivElement>();
    const [side, changeSide] = useState<DetachableKind>(() => previewPlace(view.id).side ?? 'diff');
    const setSide = (next: DetachableKind) => {
        keepPreviewPlace(view.id, { side: next });
        changeSide(next);
    };
    const columnsRound = useStore((state) => state.columnsRound);
    const [wanted, setWanted] = useState<{ url: string; at: number }>();
    const allSessions = useStore((state) => state.data.sessions);
    const team = useMemo(() => {
        const workers = workersOf(allSessions, sessionId);
        return session && workers.length > 0 ? { lead: session, workers } : undefined;
    }, [allSessions, sessionId, session]);
    const lastPage = pages[0]?.at ?? 0;
    // If Claude shows something, it should also be visible where diff and preview share the space.
    useEffect(() => {
        if (lastPage) setSide('preview');
    }, [lastPage]);
    if (!terminal && !session) return null;

    const openPort = (port: number) => {
        const url = `http://localhost:${port}/`;
        if (detached.includes('preview')) return void api.request('openInPreview', url, view);
        if (!panels.preview) void api.request('saveSettings', { panels: { ...panels, preview: true } });
        setWanted({ url, at: Date.now() });
        setSide('preview');
    };
    const beside = (['diff', 'preview'] as const).filter((kind) => panels[kind] && !detached.includes(kind));
    const isStacked = beside.length === 2 && width < BOTH;
    const current = beside.includes(side) ? side : beside[0];
    const hasSteps = panels.steps && sessionId !== undefined && width >= (beside.length > 0 ? STEPS_BESIDE_TWO : STEPS_BESIDE_ONE);
    const panel = (kind: DetachableKind) =>
        kind === 'diff' ? <DiffPanel repos={repos} sessionId={sessionId} isActive={isActive && (!isStacked || current === 'diff')} {...send} /> : <PreviewPanel terminalId={terminal?.id} repos={repos} home={home} sessionId={sessionId} ports={detail?.ports ?? NONE} pages={pages} wanted={wanted} {...send} />;
    const isWide = width >= BOTH;
    const columns = [
        ...(hasSteps ? [{ key: 'steps', weight: beside.length === 0 ? (isWide ? 5 : 12) : isWide ? 12 : 20, min: 200, content: <StepsPanel detail={detail} previous={session?.previous} team={team} /> }] : []),
        { key: 'terminal', weight: isWide ? 31 : 44, min: 380, content: <ClaudeWindow terminal={terminal} session={session} detail={detail} repos={repos} isActive={isActive} onOpenPort={openPort} /> },
        ...(isStacked && current
            ? [
                  {
                      key: 'side',
                      weight: 36,
                      min: 320,
                      content: (
                          <Stack kinds={beside} side={current}>
                              {panel}
                          </Stack>
                      ),
                  },
              ]
            : beside.map((kind) => ({ key: kind, weight: kind === 'diff' ? 27 : 30, min: 340, content: panel(kind) }))),
    ];
    const pickSide = (kind: DetachableKind) => {
        if (kind === current) return void api.request('saveSettings', { panels: { ...panels, diff: false, preview: false } });
        if (!panels[kind]) void api.request('saveSettings', { panels: { ...panels, [kind]: true } });
        setSide(kind);
    };
    const shared: SharedSide | undefined = width > 0 && !isWide ? { current, pick: pickSide } : undefined;
    const name = columns.map((column) => column.key).join('-');
    return (
        <div className="view with-status">
            <div ref={box}>
                <SharedSideContext value={shared}>{width > 0 && <Columns key={`${name} ${columnsRound}`} name={name} columns={columns} />}</SharedSideContext>
            </div>
            <StatusBar isBeside={isBeside} shared={shared} />
        </div>
    );
}
