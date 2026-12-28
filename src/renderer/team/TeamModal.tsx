import { useMemo } from 'react';
import { showSession } from '../lib/actions.ts';
import { clock, count } from '../lib/format.ts';
import { setState, useStore } from '../lib/store.ts';
import { fiveHourLimit, teams } from '../lib/team.ts';
import { useNow } from '../lib/useNow.ts';
import { TeamList } from '../panels/TeamList.tsx';
import { Button } from '../ui/Button.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { Quiet } from '../widgets/Widget.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

const close = () => setState({ overlay: null });

/** All workers of all sessions at a glance. */
export function TeamModal() {
    const sessions = useStore((state) => state.data.sessions);
    const projects = useStore((state) => state.data.projects);
    const statuses = useStore((state) => state.data.statuses);
    const now = useNow(30_000);
    const all = useMemo(() => teams(sessions), [sessions]);
    const limit = fiveHourLimit(statuses, now);
    const working = all.flatMap(({ workers }) => workers).filter((worker) => worker.state === 'busy').length;
    return (
        <Modal label={t.project.team} onClose={close}>
            <div className="modal team-modal">
                <ModalHeader title={t.project.team} onClose={close} isFocused />
                <div className="team-groups scroll">
                    {all.length === 0 && <Quiet>{t.project.noSessionHasWorkersRight}</Quiet>}
                    {all.map((team) => (
                        <section key={team.lead.id} aria-label={team.lead.title}>
                            <header>
                                <StateSign state={team.lead.state} steps={team.lead.toolCount} />
                                <h3>{team.lead.title}</h3>
                                <span>{projects.find((project) => team.lead.repos.includes(project.path))?.name}</span>
                                <Button icon="forward" onClick={() => showSession(team.lead.id)}>{t.project.toTheSession}</Button>
                            </header>
                            <TeamList team={team} />
                        </section>
                    ))}
                </div>
                <footer>
                    <span>
                        {count(working, t.project.workerBusy, t.project.workersBusy)}
                        {limit && t.project.n5HourLimitAtFree(Math.round(limit.used), clock(limit.resetsAt))}
                    </span>
                </footer>
            </div>
        </Modal>
    );
}
