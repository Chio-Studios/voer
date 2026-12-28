import { useMemo, useState, type ReactNode } from 'react';
import { remoteTerminal, type RemoteSession, type SharedWindow, type WindowPart } from '../../shared/devices.ts';
import type { OpenTerminal, SessionDetail } from '../../shared/types.ts';
import { useStore } from '../lib/store.ts';
import { StatusBar } from '../panels/StatusBar.tsx';
import { StepsPanel } from '../panels/StepsPanel.tsx';
import { TerminalPanel } from '../panels/TerminalPanel.tsx';
import { Choice } from '../ui/Choice.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Columns } from '../workspace/Columns.tsx';
import { useWidth } from '../workspace/useWidth.ts';
import { DeviceSign } from './DeviceSign.tsx';
import { t } from '../../texts/index.ts';

const STEPS_BESIDE = 820;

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
    const hasSteps = panels.steps && width >= STEPS_BESIDE;
    const columns = [
        ...(hasSteps ? [{ key: 'steps', weight: 12, min: 200, content: <StepsPanel detail={detail} isRemote /> }] : []),
        {
            key: 'terminal',
            weight: 44,
            min: 380,
            content: (
                <div className="claude-window">
                    <TerminalPanel key={terminal.id} terminal={terminal} detail={null} isActive heading={heading} fact={title} />
                    <footer className="claude-bar">
                        <p className="faint">{state}</p>
                    </footer>
                </div>
            ),
        },
    ];
    return (
        <div className="view with-status remote-window" data-away={isAway || undefined}>
            <div ref={box}>{width > 0 && <Columns key={hasSteps ? 'steps' : 'alone'} name={`remote-${hasSteps ? 'steps' : 'alone'}`} columns={columns} />}</div>
            <StatusBar isBeside={isBeside} shared={undefined} kinds={['steps']} />
        </div>
    );
}
