import { useEffect, useState } from 'react';
import type { DayProject } from '../../shared/types.ts';
import { attempt, showSession, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { tint } from '../github/parts.tsx';
import { ShareBar } from '../lib/charts.tsx';
import { projectColor } from '../lib/colors.ts';
import { count } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { notice, useStore } from '../lib/store.ts';
import { sortDays, useSort, type DaySort } from './sorting.ts';
import { Quiet, SortBar, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const REFRESH = 60_000;
const sorts = (): [DaySort, string][] => [
    ['commits', t.widgets.commits2],
    ['sessions', t.widgets.sessions2],
    ['name', t.widgets.name],
];

export function dayText(days: DayProject[]): string {
    return days.map(({ name, commits, sessions }) => [`${name}:`, ...sessions.map(({ title }) => `- ${title}`), ...commits.map((commit) => `- Commit: ${commit}`)].join('\n')).join('\n\n');
}

export function Today() {
    const isReady = useStore((state) => state.data.ready && state.data.projectsAt > 0);
    const projects = useStore((state) => state.data.projects);
    const settings = useStore((state) => state.data.settings);
    const [days, setDays] = useState<DayProject[]>();
    const [sort, setSort] = useSort('today', sorts());
    const colorOf = (path: string) => projectColor({ projects, settings }, path) ?? 'var(--fg3)';
    const shown = sortDays(days ?? [], sort);
    const commits = shown.reduce((sum, day) => sum + day.commits.length, 0);
    useEffect(() => {
        if (!isReady) return;
        const load = () => void attempt(() => api.request('today')).then((next) => next && setDays(next));
        load();
        const timer = setInterval(load, REFRESH);
        return () => clearInterval(timer);
    }, [isReady]);
    return (
        <Widget
            title={t.widgets.today2}
            isLoading={!days}
            {...(days ? { fact: count(commits, t.widgets.commit, t.widgets.commits) } : {})}
            tools={
                <Button icon="copy" disabled={!days?.length} onClick={() => void navigator.clipboard.writeText(dayText(shown)).then(() => notice(t.widgets.reviewCopied))}>
                    {t.widgets.copy}
                </Button>
            }
        >
            {!days && <Loading />}
            {days?.length === 0 && <Quiet>{t.widgets.nothingHasHappenedYetToday}</Quiet>}
            <ShareBar label={t.widgets.commitsPerProject} slices={shown.map((day) => ({ key: day.path, name: day.name, amount: day.commits.length, color: colorOf(day.path) }))} />
            {shown.length > 1 && <SortBar value={sort} options={sorts()} onChange={setSort} />}
            {shown.map(({ path, name, commits, sessions }) => (
                <details key={path} className="day-project" style={tint(colorOf(path))} open={shown.length < 4}>
                    <summary>
                        <b>{name}</b>
                        <small>
                            {count(sessions.length, t.widgets.session, t.widgets.sessions)}, {count(commits.length, t.widgets.commit, t.widgets.commits)}
                        </small>
                    </summary>
                    <ul className="day">
                        {sessions.map(({ id, title }) => (
                            <li key={id}>
                                <Button variant="link" onClick={() => showSession(id)}>
                                    {title}
                                </Button>
                            </li>
                        ))}
                        {commits.map((commit, index) => (
                            <li key={index}>{commit}</li>
                        ))}
                    </ul>
                    <Button variant="link" onClick={() => showView({ kind: 'project', id: path })}>
                        {t.widgets.openProject}
                    </Button>
                </details>
            ))}
        </Widget>
    );
}
