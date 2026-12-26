import { setState, useStore } from '../lib/store.ts';
import { pickSort, toggle } from './controls.ts';
import { MapInfo } from './MapInfo.tsx';
import { setOptions, sortsFor, toggleWidgets, useOptions, type Layout, type TableKind } from './options.ts';
import { Button } from '../ui/Button.tsx';
import { Choice, Toggles } from '../ui/Choice.tsx';
import { Select } from '../ui/Select.tsx';
import { t } from '../../texts/index.ts';

const views = (): [Layout, string, string][] => [
    ['map', t.map.map, 'M6 1v3M6 8v3M1 6h3M8 6h3M6 4.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8'],
    ['orbit', t.map.orbit, 'M6 1.2a4.8 4.8 0 1 0 0 9.6a4.8 4.8 0 1 0 0-9.6M6 4.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0-2.4'],
    ['matrix', t.map.grid, 'M1.5 1.5h3.6v3.6H1.5ZM6.9 1.5h3.6v3.6H6.9ZM1.5 6.9h3.6v3.6H1.5ZM6.9 6.9h3.6v3.6H6.9Z'],
    ['table', t.map.table, 'M1.5 2h9v2.2h-9ZM1.5 6h9M1.5 8h9M1.5 10h9'],
];
const tableKinds = (): [TableKind, string][] => [
    ['session', t.map.sessions2],
    ['project', t.map.projects],
    ['task', 'GitHub'],
    ['note', t.map.knowledge],
];

/** Above the map there is only what is needed constantly. Everything else is in the settings. */
export function MapBar({ onShow }: { onShow: (layout: Layout) => void }) {
    const options = useOptions();
    const ended = useStore((state) => state.data.sessions.filter((session) => session.state === 'ended').length);
    const isList = options.layout === 'table' || options.layout === 'matrix';
    const hasWidgets = options.widgetsIn.includes(options.layout);
    return (
        <div className="map-bar" role="toolbar" aria-label={t.map.view}>
            <Choice
                label={t.map.view}
                value={options.layout}
                options={views().map(([layout, name, path]) => [
                    layout,
                    <>
                        <svg viewBox="0 0 12 12" className="glyph" aria-hidden="true">
                            <path d={path} />
                        </svg>
                        {name}
                    </>,
                ])}
                onChange={onShow}
            />
            {options.layout === 'table' && <Choice label={t.map.whatTheTableShows} value={options.table} options={tableKinds()} onChange={(table) => toggle({ table, sort: 'recent' })} />}
            {isList && (
                <label>
                    {t.map.sortedBy}
                    <Select value={options.sort} options={sortsFor(options).map(([value, label]) => ({ value, label }))} onChange={pickSort} />
                </label>
            )}
            <MapInfo />
            <input type="search" value={options.filter} placeholder={t.map.filter} aria-label={t.map.filterMap} onChange={(event) => setOptions({ filter: event.target.value })} />
            <Toggles
                label={t.map.onTheMap}
                options={[
                    { key: 'ended', label: t.map.finished2(ended), isOn: options.ended, title: t.map.bKey },
                    { key: 'tasks', label: t.map.issuesAndPrs, isOn: options.tasks, title: t.map.gKey },
                    { key: 'notes', label: t.map.knowledge, isOn: options.notes, title: t.map.nKeySearchAlwaysFinds },
                    { key: 'widgets', label: t.map.widgets, isOn: hasWidgets, title: t.map.wKey },
                ]}
                onToggle={(key) => (key === 'widgets' ? toggleWidgets() : toggle({ [key]: !options[key] }))}
            />
            {hasWidgets && (
                <Button icon="plus" onClick={() => setState({ overlay: 'widgets', widgetDraft: null })}>
                    {t.map.widget}
                </Button>
            )}
        </div>
    );
}
