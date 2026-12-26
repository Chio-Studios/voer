import { useEffect, useMemo, useRef, useState } from 'react';
import type { BackgroundShell } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { duration } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Popover } from '../ui/Popover.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const REFRESH_OUTPUT = 2000;

function ShellRow({ shell, onOpenPort }: { shell: BackgroundShell; onOpenPort: (port: number) => void }) {
    const [isOpen, setOpen] = useState(false);
    const [isAsking, setAsking] = useState(false);
    const [output, setOutput] = useState('');
    const end = useRef<HTMLPreElement>(null);
    useEffect(() => {
        if (!isOpen || !shell.output) return;
        const load = () => void attempt(() => api.request('shellOutput', shell.pid)).then((text) => setOutput(text ?? ''));
        load();
        const timer = setInterval(load, REFRESH_OUTPUT);
        return () => clearInterval(timer);
    }, [isOpen, shell.pid, shell.output]);
    useEffect(() => {
        if (end.current) end.current.scrollTop = end.current.scrollHeight;
    }, [output]);
    return (
        <li>
            <div>
                <i className="dot busy" />
                <Button className="shell-name" aria-expanded={isOpen} title={shell.command} onClick={() => setOpen(!isOpen)}>
                    {shell.label}
                </Button>
                <small>{duration(Date.now() - shell.startedAt)}</small>
                {shell.ports.map((port) => (
                    <Button icon="browser" key={port} onClick={() => onOpenPort(port)}>
                        :{port}
                    </Button>
                ))}
                {isAsking ? (
                    <Button icon="stop" variant="danger" onBlur={() => setAsking(false)} onClick={() => void attempt(() => api.request('stopShell', shell.pid))}>
                        {t.panels.reallyStop}
                    </Button>
                ) : (
                    <Button icon="stop" onClick={() => setAsking(true)}>
                        {t.panels.stop}
                    </Button>
                )}
            </div>
            {isOpen && <pre ref={end}>{output || (shell.output ? t.panels.noOutputYet : shell.command)}</pre>}
        </li>
    );
}

export function BackgroundShells({ sessionId, onOpenPort }: { sessionId: string | undefined; onOpenPort: (port: number) => void }) {
    const all = useStore((state) => state.data.shells);
    const shells = useMemo(() => all.filter((shell) => shell.sessionId === sessionId).sort((a, b) => a.startedAt - b.startedAt), [all, sessionId]);
    if (shells.length === 0) return null;
    return (
        <Popover icon="terminal" label={t.panels.inTheBackground(shells.length)} isAlert>
            <ul className="shells">
                {shells.map((shell) => (
                    <ShellRow key={shell.pid} shell={shell} onOpenPort={onOpenPort} />
                ))}
            </ul>
        </Popover>
    );
}
