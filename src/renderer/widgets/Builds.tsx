import { useMemo, useState } from 'react';
import { Loading } from '../lib/Loading.tsx';
import { BuildRow, DeployRow } from '../github/BuildRows.tsx';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { latestBuilds } from '../lib/builds.ts';
import { useStore } from '../lib/store.ts';
import { useEntry } from './entry.ts';
import { titleOf } from './kinds.ts';
import { useSort } from './sorting.ts';
import { Quiet, SortBar, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const views = (): ['builds' | 'deploys', string][] => [
    ['builds', t.widgets.actions],
    ['deploys', t.widgets.deploysAndVersions],
];
const SHOWN = 30;
const RANK = { running: 0, failed: 1, ok: 2, cancelled: 3 };

export function Builds() {
    const entry = useEntry();
    const builds = useStore((state) => state.data.builds);
    const isFirst = useStore((state) => state.data.buildsAt === 0);
    const [isReloading, setReloading] = useState(false);
    const reload = async () => {
        setReloading(true);
        await attempt(() => api.request('refreshBuilds'));
        setReloading(false);
    };
    const deploys = useStore((state) => state.data.github.deploys);
    const [view, setView] = useSort('builds-view', views());
    const latest = useMemo(() => latestBuilds(builds).sort((a, b) => RANK[a.state] - RANK[b.state] || b.startedAt - a.startedAt), [builds]);
    const amount = (state: 'running' | 'failed') => latest.filter((build) => build.state === state).length;
    const [running, failed] = [amount('running'), amount('failed')];
    const fact = failed > 0 ? t.widgets.red(failed) : running > 0 ? t.widgets.running(running) : t.widgets.allGreen;
    return (
        <Widget
            title={titleOf(entry)}
            isLoading={isFirst || isReloading}
            fact={latest.length ? fact : isFirst ? '' : t.widgets.none}
            isAlert={failed > 0}
            tools={
                <Button icon="reload" disabled={isReloading} onClick={() => void reload()}>
                    {isReloading ? t.widgets.loading : t.widgets.reload}
                </Button>
            }
        >
            <SortBar value={view} options={views()} onChange={setView} />
            <ul>
                {view === 'builds' && latest.slice(0, SHOWN).map((build) => <BuildRow key={`${build.repo}${build.id}`} build={build} />)}
                {view === 'deploys' && deploys.slice(0, SHOWN).map((deploy) => <DeployRow key={`${deploy.repo}${deploy.kind}${deploy.name}`} deploy={deploy} />)}
            </ul>
            {isFirst && <Loading rows={5} />}
            {!isFirst && view === 'builds' && latest.length === 0 && <Quiet>{t.widgets.nothingHasRunHere}</Quiet>}
            {!isFirst && view === 'deploys' && deploys.length === 0 && <Quiet>{t.widgets.noDeployOrVersionYet}</Quiet>}
        </Widget>
    );
}
