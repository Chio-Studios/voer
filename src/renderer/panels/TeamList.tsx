import { hasMainKey } from '../lib/keys.ts';
import { useEffect, useState } from 'react';
import type { SessionSummary, WorkerReport } from '../../shared/types.ts';
import { attempt, showSession } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { timeLeft } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { Markdown } from '../lib/markdown.tsx';
import { notice, useStore } from '../lib/store.ts';
import { isStuck, usageInTeam, workedFor, workerText, type TeamOf } from '../lib/team.ts';
import { useNow } from '../lib/useNow.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

const openLink = (target: string) => void api.request('openExternal', target);

function TellForm({ worker, onDone }: { worker: SessionSummary; onDone: () => void }) {
    const [text, setText] = useState('');
    const [isBusy, setBusy] = useState(false);
    const send = async () => {
        if (!text.trim() || isBusy) return;
        setBusy(true);
        const isSent = await attempt(() => api.request('tellWorker', worker.id, text).then(() => true));
        setBusy(false);
        if (!isSent) return;
        onDone();
        notice(t.panels.wentToTheLeadWho(worker.title));
    };
    return (
        <form
            className="approval-return"
            onSubmit={(event) => {
                event.preventDefault();
                void send();
            }}
            onKeyDown={(event) => {
                if (event.key !== 'Enter' || !hasMainKey(event)) return;
                event.preventDefault();
                void send();
            }}
        >
            <textarea aria-label={t.panels.messageTo(worker.title)} autoFocus rows={2} className="scroll" placeholder={t.panels.whatShouldItKnow} value={text} disabled={isBusy} onChange={(event) => setText(event.target.value)} />
            <div className="chips">
                <Button icon="send" type="submit" variant="primary" disabled={!text.trim() || isBusy}>
                    {t.panels.sendThroughTheLead}
                </Button>
                <Button onClick={onDone}>{t.panels.cancel}</Button>
            </div>
        </form>
    );
}

function WorkerDetail({ worker, canSteer }: { worker: SessionSummary; canSteer: boolean }) {
    const [report, setReport] = useState<WorkerReport | null>();
    const [isTelling, setTelling] = useState(false);
    useEffect(() => {
        let isCurrent = true;
        void attempt(() => api.request('workerReport', worker.id)).then((next) => isCurrent && setReport(next ?? null));
        return () => {
            isCurrent = false;
        };
    }, [worker.id, worker.lastText, worker.state]);
    const stop = async () => {
        const isSent = await attempt(() => api.request('stopWorker', worker.id).then(() => true));
        if (isSent) notice(t.panels.theLeadIsStopping(worker.title));
    };
    return (
        <div className="worker-detail">
            {report === undefined && <Loading />}
            {report?.brief && (
                <section>
                    <h4>{t.panels.task}</h4>
                    <div className="worker-text scroll">
                        <Markdown source={report.brief} onLink={openLink} />
                    </div>
                </section>
            )}
            {report && (
                <section>
                    <h4>{worker.state === 'busy' ? t.panels.lastSaid : t.panels.report}</h4>
                    <div className="worker-text scroll">{report.report ? <Markdown source={report.report} onLink={openLink} /> : <p>{t.panels.nothingYet}</p>}</div>
                </section>
            )}
            {isTelling ? (
                <TellForm worker={worker} onDone={() => setTelling(false)} />
            ) : (
                <div className="chips">
                    <Button icon="note" onClick={() => showSession(worker.id)}>{t.panels.wholeConversation}</Button>
                    {canSteer && <Button icon="reply" onClick={() => setTelling(true)}>{t.panels.tellItSomething}</Button>}
                    {canSteer && worker.state !== 'ended' && <ConfirmButton icon="pause" label={t.panels.stop2} onConfirm={() => void stop()} />}
                </div>
            )}
        </div>
    );
}

/** The workers of a session: who is working on what, unfolded with task and report. */
export function TeamList({ team }: { team: TeamOf }) {
    const now = useNow(5000);
    const [openId, setOpenId] = useState('');
    const canSteer = useStore((state) => state.data.terminals.some((terminal) => terminal.sessionId === team.lead.id && terminal.running));
    return (
        <ul className="team">
            {team.workers.map((worker) => {
                const isOpen = openId === worker.id;
                const step = worker.state === 'busy' ? worker.lastStep : '';
                return (
                    <li key={worker.id} data-state={isStuck(worker, now) ? 'stuck' : worker.state}>
                        <Button className="worker-row" aria-expanded={isOpen} title={[worker.title, worker.task, step].filter(Boolean).join('\n')} onClick={() => setOpenId(isOpen ? '' : worker.id)}>
                            <StateSign state={worker.state} steps={worker.toolCount} />
                            <b>{worker.title}</b>
                            <em>{workerText(worker, now)}</em>
                            {worker.task && <span>{worker.task}</span>}
                            {step && <span className="worker-step">{step}</span>}
                            <small title={t.panels.durationAndEstimatedShare}>
                                {`${timeLeft(workedFor(worker, now))}, ${t.panels.shareOfUsage(usageInTeam(worker, team))}`}
                            </small>
                        </Button>
                        {isOpen && <WorkerDetail worker={worker} canSteer={canSteer} />}
                    </li>
                );
            })}
        </ul>
    );
}
