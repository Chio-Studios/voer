import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { useHud } from './focus.ts';
import { useOptions, type Layout } from './options.ts';
import { t } from '../../texts/index.ts';

const HELP: Record<Layout, string> = {
    get map() { return t.map.theMouseWheelZooms; },
    get orbit() { return t.map.aClickBrings; },
    get matrix() { return t.map.oneColumnPerProject; },
    get table() { return t.map.theMouseWheelScrollsArrow; },
};

/** What is in view right now, otherwise how much there is in total. */
export function MapInfo() {
    const { sessions, terminals, projects, notes, ready, github, buildsAt, projectsAt } = useStore((state) => state.data);
    const master = terminals.find((terminal) => terminal.role === 'master')?.sessionId;
    const missing = [!ready && t.map.transcriptsSoFar(sessions.length), projectsAt === 0 && t.map.projects, github.updatedAt === 0 && !github.error && 'GitHub', github.updatedAt > 0 && buildsAt === 0 && t.map.builds].filter(Boolean);
    const { node, zoom } = useHud();
    const { layout } = useOptions();
    const total = `${count(sessions.filter((session) => !session.lead && session.id !== master).length, t.map.session, t.map.sessions)}, ${count(projects.length, t.map.project2, t.map.projects2)}, ${count(notes.length, t.map.note, t.map.notes)}`;
    return (
        <>
            <span className={`map-info ${node?.state ?? ''}`} title={HELP[layout]}>
                {node ? (
                    <>
                        <b>{[node.content.device, node.content.eyebrow].filter(Boolean).join(', ')}</b> <strong>{node.content.title}</strong> {node.content.foot}
                    </>
                ) : missing.length > 0 ? (
                    <span className="loading-line">{t.map.loading} {missing.join(', ')}</span>
                ) : (
                    total
                )}
            </span>
            <span className="map-help">{HELP[layout]}</span>
            {layout !== 'table' && <span className="map-zoom">{Math.round(zoom * 100)} %</span>}
        </>
    );
}
