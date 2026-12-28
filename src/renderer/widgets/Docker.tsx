import { Loading } from '../lib/Loading.tsx';
import { useMemo, useState } from 'react';
import type { Container } from '../../shared/widgets.ts';
import { tint } from '../github/parts.tsx';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { projectColor } from '../lib/colors.ts';
import { memorySize } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { useEntry, useRefresh } from './entry.ts';
import { titleOf } from './kinds.ts';
import { byName, useSort } from './sorting.ts';
import { Quiet, SortBar, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';
import { byAlphabet, decimal } from '../../shared/words.ts';

const sorts = (): ['name' | 'cpu' | 'memory', string][] => [
    ['name', t.widgets.name],
    ['cpu', 'CPU'],
    ['memory', 'RAM'],
];
const EVERY = 6000;
type Action = 'start' | 'stop' | 'restart';

/** Containers by Compose project. Here they are only started and stopped, never deleted. */
export function Docker() {
    const entry = useEntry();
    const { projects, settings } = useStore((state) => state.data);
    const { data, error, reload, isLoading } = useRefresh(() => api.request('docker'), EVERY, 'docker');
    const [sort, setSort] = useSort('docker', sorts());
    const [busy, setBusy] = useState<string[]>([]);
    const containers = data?.containers ?? [];
    const running = containers.filter(({ isRunning }) => isRunning);
    const groups = useMemo(() => [...Map.groupBy(containers, ({ group, name }) => group || name)].sort(([a, one], [b, two]) => Number(two.some(({ isRunning }) => isRunning)) - Number(one.some(({ isRunning }) => isRunning)) || byAlphabet(a, b)), [containers]);
    const most = Math.max(1, ...running.map(({ memory }) => memory));
    const act = async (targets: Container[], action: Action) => {
        const ids = targets.map(({ id }) => id);
        setBusy((current) => [...current, ...ids]);
        await attempt(() => api.request('actDocker', ids, action));
        setBusy((current) => current.filter((id) => !ids.includes(id)));
        reload();
    };
    const order = (list: Container[]) => (sort === 'name' ? list.toSorted(byName(({ name }) => name)) : list.toSorted((a, b) => b[sort] - a[sort]));
    if (data?.state !== 'on') {
        return (
            <Widget isLoading={isLoading} title={titleOf(entry)} fact={data ? t.widgets.off : ''}>
                {!data && !error && <Loading rows={5} />}
                {(data || error) && <Quiet>{error || (data?.state === 'missing' ? t.widgets.dockerIsNotInstalled : t.widgets.dockerIsNotRunningRight)}</Quiet>}
                {data?.state === 'off' && (
                    <div className="widget-form">
                        <Button icon="play" onClick={() => void attempt(() => api.request('openDocker'))}>
                            {t.widgets.startDocker}
                        </Button>
                    </div>
                )}
            </Widget>
        );
    }
    return (
        <Widget isLoading={isLoading} title={titleOf(entry)} fact={t.widgets.running4(running.length)} isAlert={containers.some(({ isRunning, health }) => isRunning && health === 'unhealthy')} tools={<em>{running.length} {t.widgets.of} {containers.length} {t.widgets.running3}</em>}>
            {containers.length === 0 && <Quiet>{t.widgets.noContainersYet}</Quiet>}
            {containers.length > 1 && <SortBar value={sort} options={sorts()} onChange={setSort} />}
            {groups.map(([name, list]) => {
                const folder = list[0]?.folder ?? '';
                const project = projects.find(({ path }) => path === folder);
                const active = list.filter(({ isRunning }) => isRunning);
                return (
                    <section key={name} className="docker-group" style={tint(projectColor({ projects, settings }, project?.path) ?? 'var(--fg3)')}>
                        <header>
                            <b>{name}</b>
                            <small>
                                {active.length} {t.widgets.of} {list.length}
                            </small>
                            {active.length < list.length && (
                                <Button icon="play" variant="more" disabled={list.some(({ id }) => busy.includes(id))} onClick={() => void act(list.filter(({ isRunning }) => !isRunning), 'start')}>
                                    {list.length > 1 ? t.widgets.startAll : t.widgets.start}
                                </Button>
                            )}
                            {active.length > 0 && list.length > 1 && <ConfirmButton icon="stop" label={t.widgets.stopAll} isBusy={active.some(({ id }) => busy.includes(id))} onConfirm={() => void act(active, 'stop')} />}
                        </header>
                        <ul>
                            {order(list).map((container) => (
                                <li key={container.id} title={`${container.image}\n${container.status}`} data-off={container.isRunning ? undefined : ''}>
                                    <i className={`dot docker-${container.isRunning ? container.health : 'off'}`} />
                                    <span>
                                        {container.name}
                                        <small>{container.isRunning ? [container.ports && `:${container.ports}`, container.health === 'unhealthy' && t.widgets.unhealthy].filter(Boolean).join(', ') || container.status : t.widgets.stopped}</small>
                                    </span>
                                    {container.isRunning && (
                                        <em>
                                            {decimal(container.cpu, 1)} %<br />
                                            {memorySize(container.memory)}
                                        </em>
                                    )}
                                    {container.isRunning ? <ConfirmButton icon="stop" label={t.widgets.stop} isBusy={busy.includes(container.id)} onConfirm={() => void act([container], 'stop')} /> : <Button icon="play" variant="more" disabled={busy.includes(container.id)} onClick={() => void act([container], 'start')}>{t.widgets.start}</Button>}
                                    {container.isRunning && (
                                        <i className="track">
                                            <i style={{ transform: `scaleX(${container.memory / most})` }} />
                                        </i>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </section>
                );
            })}
        </Widget>
    );
}
