import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OpenTerminal, SessionDetail } from '../../shared/types.ts';
import { isRemoteTerminal } from '../../shared/devices.ts';
import { closeTerminal } from '../lib/actions.ts';
import { shortPath } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { attach, onScrolledAway, restart, scrollToEnd } from '../lib/terminal-registry.ts';
import { Panel } from './Panel.tsx';
import { ToEnd } from './ToEnd.tsx';
import { ShotStrip } from './ShotStrip.tsx';
import { OperatedStrip } from './OperatedStrip.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

interface TerminalPanelProps {
    terminal: OpenTerminal;
    detail: SessionDetail | null;
    isActive: boolean;
    hasHeader?: boolean;
    heading?: ReactNode;
    /** Instead of the folder. */
    fact?: string;
}

export function TerminalPanel({ terminal, detail, isActive, hasHeader = true, heading, fact }: TerminalPanelProps) {
    const box = useRef<HTMLDivElement>(null);
    const home = useStore((state) => state.data.home);
    const wasRunning = useRef(false);
    if (terminal.running) wasRunning.current = true;
    useEffect(() => (isActive && box.current ? attach(terminal.id, box.current) : undefined), [terminal.id, isActive]);
    const [isAway, setAway] = useState(false);
    useEffect(() => onScrolledAway(terminal.id, setAway), [terminal.id, isActive]);
    const hasEnded = wasRunning.current && !terminal.running;
    return (
        <Panel title={terminal.kind === 'claude' ? t.panels.claudeCode : t.panels.terminal} className="terminal" heading={heading} hasHeader={hasHeader} fact={fact ?? shortPath(terminal.cwd, home)}>
            <OperatedStrip terminalId={terminal.id} />
            <div ref={box} className="terminal-box" />
            {isAway && <ToEnd onClick={() => scrollToEnd(terminal.id)} />}
            <ShotStrip detail={detail} />
            {hasEnded && (
                <div className="strip">
                    <span>{t.panels.ended}</span>
                    <Button icon={terminal.kind === 'claude' ? 'play' : 'reload'} variant="primary" onClick={() => void restart(terminal.id)}>
                        {terminal.kind === 'claude' ? t.panels.resume : t.panels.restart}
                    </Button>
                    {!isRemoteTerminal(terminal.id) && <Button onClick={() => void closeTerminal(terminal.id)}>{t.panels.close}</Button>}
                </div>
            )}
        </Panel>
    );
}
