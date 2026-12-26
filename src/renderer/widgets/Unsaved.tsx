import { useMemo } from 'react';
import { showView } from '../lib/actions.ts';
import { projectColor } from '../lib/colors.ts';
import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { useEntry } from './entry.ts';
import { titleOf } from './kinds.ts';
import { byName, useSort } from './sorting.ts';
import { Quiet, Row, SortBar, Widget } from './Widget.tsx';
import { t } from '../../texts/index.ts';

const sorts = (): ['ahead' | 'changed' | 'name', string][] => [
    ['ahead', t.widgets.commits2],
    ['changed', t.widgets.files],
    ['name', t.widgets.name],
];

/** What is only on this computer. */
export function Unsaved() {
    const entry = useEntry();
    const { projects, settings } = useStore((state) => state.data);
    const [sort, setSort] = useSort('unsaved', sorts());
    const open = useMemo(() => {
        const names = byName((project: (typeof projects)[number]) => project.name);
        return projects.filter((project) => project.ahead > 0 || project.changed > 0 || !project.github).sort((a, b) => (sort === 'name' ? 0 : b[sort] - a[sort]) || names(a, b));
    }, [projects, sort]);
    return (
        <Widget title={titleOf(entry)} fact={count(open.length, t.widgets.project2, t.widgets.projects)} tools={<em>{count(open.length, t.widgets.project2, t.widgets.projects)}</em>}>
            {open.length === 0 && <Quiet>{t.widgets.everythingIsOnGithub}</Quiet>}
            {open.length > 1 && <SortBar value={sort} options={sorts()} onChange={setSort} />}
            <ul>
                {open.map((project) => (
                    <Row key={project.path} mark={<i className="dot" style={{ background: projectColor({ projects, settings }, project.path) ?? 'var(--fg3)' }} />} title={project.name} note={[project.ahead > 0 && t.widgets.notPushed(project.ahead), project.changed > 0 && t.widgets.changed(project.changed), !project.github && t.widgets.notOnGithub].filter(Boolean).join(', ')} onClick={() => showView({ kind: 'project', id: project.path })} />
                ))}
            </ul>
        </Widget>
    );
}
