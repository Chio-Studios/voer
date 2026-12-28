import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { remoteKey, remoteTerminal, type RemoteSession, type SharedWindow, type WindowInfo, type WindowPart } from '../../shared/devices.ts';
import type { OpenTerminal, SessionDetail } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { ElsewhereContext, remoteSource, WorkSourceContext } from '../lib/work-source.ts';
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
import { DeviceSign } from './DeviceSign.tsx';
import { t } from '../../texts/index.ts';

const STEPS_BESIDE = 820;
const STEPS_BESIDE_DIFF = 1150;
const INFO_EVERY = 3000;
const DELIVERY_ROUNDS = 20;
const DELIVERY_EVERY = 150;
const NOTHING: WindowInfo = { repos: [] };

/** Repos and context of the window, looked up again and again as long as the device is connected. */
function useWindowInfo(window: string, isAway: boolean): WindowInfo {
    const [repos, setRepos] = useState(NOTHING.repos);
    const [status, setStatus] = useState(NOTHING.status);
    useEffect(() => {
        if (isAway) return;
        let isCurrent = true;
        const load = () =>
            void api.request('remoteInfo', window).then(
                (next) => {
                    if (!isCurrent) return;
                    // The context changes all the time while Claude works, the repos rarely.
                    setRepos((current) => (JSON.stringify(current) === JSON.stringify(next.repos) ? current : next.repos));
                    setStatus(next.status);
                },
                () => undefined,
            );
        load();
        const timer = setInterval(load, INFO_EVERY);
        return () => {
            isCurrent = false;
            clearInterval(timer);
        };
    }, [window, isAway]);
    return { repos, ...(status ? { status } : {}) };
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
    const panels = useStore((store) => store.data.settings.panels);
    const place = remoteKey(deviceId, window.id);
    const { repos, status } = useWindowInfo(place, isAway);
    const source = useMemo(() => remoteSource(place), [place]);
    const joined = repos.map(({ path }) => path).join('\n');
    const paths = useMemo(() => joined.split('\n').filter(Boolean), [joined]);
    const [part, setPart] = useState<WindowPart>('claude');
    const [box, width] = useWidth<HTMLDivElement>();
    const running = part === 'claude' ? window.isRunning : window.isShellRunning;
    const terminal = useMemo((): OpenTerminal => ({ id: remoteTerminal(deviceId, window.id, part), kind: part, cwd: folder, title, running }), [deviceId, window.id, part, folder, title, running]);
    const heading = (
        <>
            <Choice
                label={t.panels.whatRunsInTheWindow}
                value={part}
                options={[
                    ['claude', <><Icon name="chat" />{t.panels.claudeCode}</>],
                    ['shell', <><Icon name="terminal" />{t.panels.terminal}</>],
                ]}
                onChange={setPart}
            />
            <DeviceSign name={deviceName} />
        </>
    );
    const hasDiff = panels.diff;
    const hasSteps = panels.steps && width >= (hasDiff ? STEPS_BESIDE_DIFF : STEPS_BESIDE);
    const claude = window.isRunning && !isAway ? remoteTerminal(deviceId, window.id, 'claude') : undefined;
    const send = useMemo(() => {
        if (!claude) return {};
        // Behind the plain terminal Claude has to come to the front first, and that takes a moment.
        const deliver = async (how: 'sendText' | 'insertText', text: string) => {
            setPart('claude');
            for (let round = 0; round < DELIVERY_ROUNDS; round++) {
                if (await api.request(how, claude, text)) return true;
                await new Promise((done) => setTimeout(done, DELIVERY_EVERY));
            }
            return false;
        };
        return { onSend: (text: string) => deliver('sendText', text), onInsert: (text: string) => deliver('insertText', text) };
    }, [claude]);
    const insert = (text: string) => claude && void attempt(async () => send.onInsert?.(text)).then(() => focusTerminal(claude));
    const columns = [
        ...(hasSteps ? [{ key: 'steps', weight: 12, min: 200, content: <StepsPanel detail={detail} /> }] : []),
        {
            key: 'terminal',
            weight: 44,
            min: 380,
            content: (
                <div className="claude-window">
                    <TerminalPanel key={terminal.id} terminal={terminal} detail={null} isActive heading={heading} fact={title} />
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
        ...(hasDiff ? [{ key: 'diff', weight: 36, min: 340, content: <DiffPanel repos={paths} sessionId={session.key} isActive {...send} onClose={() => void api.request('saveSettings', { panels: { ...panels, diff: false } })} /> }] : []),
    ];
    const name = `remote-${columns.map(({ key }) => key).join('-')}`;
    return (
        <div className="view with-status remote-window" data-away={isAway || undefined}>
            <div ref={box}>
                <WorkSourceContext value={source}>
                    <ElsewhereContext value={repos}>{width > 0 && <Columns key={name} name={name} columns={columns} />}</ElsewhereContext>
                </WorkSourceContext>
            </div>
            <StatusBar isBeside={isBeside} shared={undefined} kinds={['steps', 'diff']} />
        </div>
    );
}
