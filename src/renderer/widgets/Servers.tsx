import { lastPart } from '../../shared/paths.ts';
import { useEffect, useMemo, useState } from 'react';
import type { Service } from '../../shared/types.ts';
import { attempt, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { projectColor } from '../lib/colors.ts';
import { openUrl } from '../lib/tasks.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { ProjectSelect } from './ProjectSelect.tsx';
import { byName, useSort } from './sorting.ts';
import { Quiet, Row, SortBar, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const LAST = 'dev-project';
const sorts = (): ['port' | 'project', string][] => [
    ['port', t.widgets.byPort],
    ['project', t.widgets.byProject],
];

/** What is running, and the fastest way to start something. The output is in the terminal that opens for it. */
export function Servers() {
    const { services, projects, terminals, settings } = useStore((state) => state.data);
    const [project, setProject] = useState(() => localStorage.getItem(LAST) ?? '');
    const [sort, setSort] = useSort('servers', sorts());
    const [scripts, setScripts] = useState<string[]>([]);
    const nameOf = useMemo(() => new Map(projects.map((entry) => [entry.path, entry.name])), [projects]);
    const isKnown = nameOf.has(project);
    useEffect(() => {
        setScripts([]);
        if (!isKnown) return;
        localStorage.setItem(LAST, project);
        void attempt(() => api.request('devScripts', project)).then((found) => setScripts(found ?? []));
    }, [project, isKnown]);
    const run = async (script: string) => {
        const terminal = await attempt(() => api.request('startDev', project, script));
        if (terminal) showView({ kind: 'terminal', id: terminal.id });
    };
    const projectName = (service: Service) => nameOf.get(service.repo) ?? service.command;
    const byPort = services.filter((service) => service.isDev).sort((a, b) => a.port - b.port);
    const running = sort === 'project' ? byPort.sort(byName(projectName)) : byPort;
    const amount = running.length === 1 ? t.widgets.n1Running : t.widgets.running4(running.length);
    const others = services.filter((service) => !service.isDev);
    const own = terminals.filter((terminal) => terminal.kind === 'shell' && terminal.running);
    return (
        <Widget title={t.widgets.devServers} fact={amount} tools={<em>{amount}</em>}>
            {running.length === 0 && <Quiet>{t.widgets.noneIsRunningRightNow}</Quiet>}
            {running.length > 1 && <SortBar value={sort} options={sorts()} onChange={setSort} />}
            <ul>
                {running.map((service) => {
                    const terminal = own.find((entry) => entry.project === service.repo);
                    return (
                        <Row key={service.port} mark={<code style={{ color: projectColor({ projects, settings }, service.repo) }}>:{service.port}</code>} title={projectName(service)} note={service.title} hint={service.cwd} {...(service.isPage ? { onClick: () => openUrl(`http://localhost:${service.port}/`) } : {})}>
                            {terminal && (
                                <Button icon="terminal" variant="more" onClick={() => showView({ kind: 'terminal', id: terminal.id })}>
                                    {t.widgets.output}
                                </Button>
                            )}
                            <ConfirmButton icon="stop" label={t.widgets.stop2} onConfirm={() => void attempt(() => api.request('stopService', service.pid, service.port))} />
                        </Row>
                    );
                })}
            </ul>
            <div className="widget-form">
                <ProjectSelect label={t.widgets.project} value={project} empty={t.widgets.chooseAProjectToStart} onChange={setProject} />
                {isKnown && scripts.length === 0 && <Quiet>{t.widgets.noStartCommandInPackage}</Quiet>}
                <ul className="scripts">
                    {scripts.map((script) => (
                        <li key={script}>
                            <code>{script}</code>
                            <Button icon="play" onClick={() => void run(script)}>
                                {t.widgets.start}
                            </Button>
                        </li>
                    ))}
                </ul>
            </div>
            {others.length > 0 && (
                <details>
                    <summary>
                        {t.widgets.permanentlyOpen} <small>{others.length}</small>
                    </summary>
                    <ul>
                        {others.map((service) => (
                            <Row key={service.port} mark={<code>:{service.port}</code>} title={lastPart(service.cwd) || service.command} note={service.title} hint={service.cwd} {...(service.isPage ? { onClick: () => openUrl(`http://localhost:${service.port}/`) } : {})} />
                        ))}
                    </ul>
                </details>
            )}
        </Widget>
    );
}
