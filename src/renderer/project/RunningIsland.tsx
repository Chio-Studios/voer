import { lastPart } from '../../shared/paths.ts';
import { useEffect, useState } from 'react';
import { attempt, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Island } from '../panels/Island.tsx';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { t } from '../../texts/index.ts';

/** Servers of this project. Only here the preview opens without a session, because only here there is something to see. */
export function RunningIsland({ path, places, onPreview }: { path: string; places: string[]; onPreview: (url: string) => void }) {
    const services = useStore((state) => state.data.services);
    const terminals = useStore((state) => state.data.terminals);
    const [scripts, setScripts] = useState<string[]>([]);
    useEffect(() => {
        let isCurrent = true;
        void attempt(() => api.request('devScripts', path)).then((found) => isCurrent && setScripts(found ?? []));
        return () => {
            isCurrent = false;
        };
    }, [path]);
    const running = services.filter((service) => places.includes(service.repo)).sort((a, b) => Number(b.isPage) - Number(a.isPage) || a.port - b.port);
    const run = async (script: string) => {
        const terminal = await attempt(() => api.request('startDev', path, script));
        if (terminal) showView({ kind: 'terminal', id: terminal.id });
    };
    if (running.length + scripts.length === 0) return null;
    return (
        <Island title={t.project.runningNow} fact={running.length > 0 ? count(running.length, t.project.service, t.project.services) : t.project.nothing}>
            <ul className="island-rows">
                {running.map((service) => {
                    const output = terminals.find((terminal) => terminal.kind === 'shell' && terminal.running && terminal.project === service.repo);
                    return (
                        <li key={service.port} title={service.cwd}>
                            <i className="dot ready" />
                            <code>:{service.port}</code>
                            <span>
                                {service.title || service.command}
                                {service.repo !== path && `, ${lastPart(service.repo)}`}
                            </span>
                            {service.isPage && (
                                <Button icon="preview" variant="primary" onClick={() => onPreview(`http://localhost:${service.port}/`)}>
                                    {t.project.view}
                                </Button>
                            )}
                            {output && <Button icon="terminal" onClick={() => showView({ kind: 'terminal', id: output.id })}>{t.project.output}</Button>}
                            {service.isDev && <ConfirmButton icon="stop" label={t.project.stop} onConfirm={() => void attempt(() => api.request('stopService', service.pid, service.port))} />}
                        </li>
                    );
                })}
                {scripts.map((script) => (
                    <li key={script}>
                        <i className="dot" />
                        <code>{script}</code>
                        <Button icon="play" onClick={() => void run(script)}>{t.project.start}</Button>
                    </li>
                ))}
            </ul>
        </Island>
    );
}
