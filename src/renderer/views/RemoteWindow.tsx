import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { remoteKey, remoteTerminal, type RemoteSession, type SharedWindow, type WindowInfo, type WindowPart } from '../../shared/devices.ts';
import type { OpenTerminal, SessionDetail } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { remoteSource, WorkSourceContext } from '../lib/work-source.ts';
import { ClaudeValues } from '../panels/ClaudeValues.tsx';
import { DiffPanel } from '../panels/DiffPanel.tsx';
import { StatusBar } from '../panels/StatusBar.tsx';
import { StepsPanel } from '../panels/StepsPanel.tsx';
import { TerminalPanel } from '../panels/TerminalPanel.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Popover } from '../ui/Popover.tsx';
import { PromptList } from '../widgets/Prompts.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Columns } from '../workspace/Columns.tsx';
import { useWidth } from '../workspace/useWidth.ts';
import { t } from '../../texts/index.ts';

const STEPS_BESIDE = 820;
const STEPS_BESIDE_DIFF = 1150;
const INFO_EVERY = 3000;
const NOTHING: WindowInfo = { repos: [] };

/** Repos and context of the window, looked up again and again as long as the device is connected. */
function useWindowInfo(window: string, isAway: boolean): WindowInfo {
    const [info, setInfo] = useState(NOTHING);
    useEffect(() => {
        if (isAway) return;
        let isCurrent = true;
        const load = () =>
            void api.request('remoteInfo', window).then(
                (next) => isCurrent && setInfo((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next)),
                () => undefined,
            );
        load();
        const timer = setInterval(load, INFO_EVERY);
        return () => {
            isCurrent = false;
            clearInterval(timer);
        };
    }, [window, isAway]);
    return info;
}

interface RemoteWindowProps {
    session: RemoteSession;
    window: SharedWindow;
    detail: SessionDetail | null;
    isBeside: boolean;
    /** Where it runs and how it is doing. */
    state: ReactNode;
}

/** The window of a session on another device, to use like one of this computer. */
export function RemoteWindow({ session, window, detail, isBeside, state }: RemoteWindowProps) {
    const { deviceId, deviceName, folder, title, isAway } = session;
    const { panels, detached } = useStore((store) => store.data.settings);
    const place = remoteKey(deviceId, window.id);
    const { repos, status } = useWindowInfo(place, isAway);
    const source = useMemo(() => remoteSource(place, repos), [place, repos]);
    const paths = useMemo(() => repos.map(({ path }) => path), [repos]);
    const [part, setPart] = useState<WindowPart>('claude');
    const [box, width] = useWidth<HTMLDivElement>();
    const running = part === 'claude' ? window.isRunning : window.isShellRunning;
    const terminal = useMemo((): OpenTerminal => ({ id: remoteTerminal(deviceId, window.id, part), kind: part, cwd: folder, title, running }), [deviceId, window.id, part, folder, title, running]);
    const heading = (
        <Choice
            label={t.panels.whatRunsInTheWindow}
            value={part}
            options={[
                ['claude', <><Icon name="chat" />{t.panels.claudeCode}</>],
                ['shell', <><Icon name="terminal" />{t.panels.terminal}</>],
            ]}
            onChange={setPart}
        />
    );
    const hasDiff = panels.diff && !detached.includes('diff');
    const hasSteps = panels.steps && width >= (hasDiff ? STEPS_BESIDE_DIFF : STEPS_BESIDE);
    const claude = part === 'claude' && window.isRunning && !isAway ? terminal.id : undefined;
    const send = useMemo(() => (claude ? { onSend: (text: string) => api.request('sendText', claude, text), onInsert: (text: string) => api.request('insertText', claude, text) } : {}), [claude]);
    const insert = (text: string) => claude && void attempt(() => api.request('insertText', claude, text)).then(() => focusTerminal(claude));
    const columns = [
        ...(hasSteps ? [{ key: 'steps', weight: 12, min: 200, content: <StepsPanel detail={detail} /> }] : []),
        {
            key: 'terminal',
            weight: 44,
            min: 380,
            content: (
                <div className="claude-window">
                    <TerminalPanel key={terminal.id} terminal={terminal} detail={null} isActive heading={heading} fact={`${deviceName}, ${title}`} />
                    <footer className="claude-bar">
                        <div className="claude-tools">
                            <span className="remote-state">{state}</span>
                            {claude && (
                                <Popover icon="note" label={t.panels.templates} isMiddle>
                                    <PromptList onPick={insert} />
                                </Popover>
                            )}
                        </div>
                        {status && <ClaudeValues status={status} />}
                    </footer>
                </div>
            ),
        },
        ...(hasDiff ? [{ key: 'diff', weight: 36, min: 340, content: <DiffPanel repos={paths} sessionId={session.key} isActive={!isAway} {...send} onClose={() => void api.request('saveSettings', { panels: { ...panels, diff: false } })} /> }] : []),
    ];
    const name = `remote-${columns.map(({ key }) => key).join('-')}`;
    return (
        <div className="view with-status remote-window" data-away={isAway || undefined}>
            <div ref={box}>
                <WorkSourceContext value={source}>{width > 0 && <Columns key={name} name={name} columns={columns} />}</WorkSourceContext>
            </div>
            <StatusBar isBeside={isBeside} shared={undefined} kinds={['steps', 'diff']} />
        </div>
    );
}
