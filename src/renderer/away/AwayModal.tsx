import { useState } from 'react';
import type { SessionSummary } from '../../shared/types.ts';
import { showSession } from '../lib/actions.ts';
import { clock, timeLeft, when } from '../lib/format.ts';
import { setState, useStore } from '../lib/store.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { workText, type AwayRow } from './report.ts';
import { keptReport } from './useAway.ts';
import { t } from '../../texts/index.ts';

const close = () => setState({ overlay: null });

const parts = (): [title: string, kinds: AwayRow['kind'][]][] => [
    [t.overview.needsYou, ['asks', 'stuck']],
    [t.overview.finished2, ['finished']],
    [t.overview.stillWorking, ['working']],
];

/** The report captures the state at the return, things may have moved on since. */
function isSettled({ kind }: AwayRow, session: SessionSummary | undefined): boolean {
    if (kind === 'finished') return false;
    if (kind === 'asks') return session?.state !== 'asks';
    return session?.state !== 'busy';
}

function timeText({ kind, at }: AwayRow, to: number): string {
    if (at === 0) return '';
    if (kind === 'finished') return clock(at);
    const since = t.overview.for(timeLeft(to - at));
    return kind === 'asks' ? t.overview.waiting(since) : kind === 'stuck' ? t.overview.silent(since) : since;
}

function lineText({ kind, text, work }: AwayRow): string {
    if (kind === 'asks') return text.endsWith('?') ? t.overview.text(text) : text;
    if (kind === 'finished') return [text, workText(work)].filter(Boolean).join(/[.!?…]$/.test(text) ? ' ' : ', ');
    return text && `${kind === 'stuck' ? t.overview.latest : t.overview.justNow}: ${text}`;
}

function Row({ row, to }: { row: AwayRow; to: number }) {
    const session = useStore((state) => state.data.sessions.find((entry) => entry.id === row.sessionId));
    const isDone = isSettled(row, session);
    const open = () => {
        close();
        showSession(row.sessionId);
    };
    const meta = [row.project, isDone ? (row.kind === 'working' ? t.overview.finishedInTheMeantime : t.overview.doneInTheMeantime) : timeText(row, to)].filter(Boolean).join(', ');
    return (
        <li data-kind={isDone ? 'finished' : row.kind}>
            <i className="dot" />
            <div>
                <b>{row.title}</b>
                <small>{meta}</small>
                <p>{lineText(row)}</p>
            </div>
            {row.hasApproval ? (
                <Button icon="check" onClick={() => setState({ overlay: 'approvals' })}>{t.overview.approve}</Button>
            ) : (
                <Button icon={row.kind === 'asks' && !isDone ? 'reply' : 'preview'} variant={row.kind === 'asks' && !isDone ? 'primary' : undefined} disabled={!session} onClick={open}>
                    {row.kind === 'asks' && !isDone ? t.overview.answer : t.overview.view}
                </Button>
            )}
        </li>
    );
}

/** What sessions did during the break and what is waiting. */
export function AwayModal() {
    const [report] = useState(keptReport);
    if (!report) return null;
    const { from, to, rows, others } = report;
    return (
        <Modal label={t.overview.whileYouWereAway} onClose={close}>
            <div className="modal away">
                <header>
                    <h2>{t.overview.whileYouWereAway}</h2>
                    <small>
                        {timeLeft(to - from)}{t.overview.since} {when(from, to).replace(t.overview.today, '')}
                    </small>
                    <CloseButton autoFocus onClick={close} />
                </header>
                <div className="away-parts scroll">
                    {parts().map(([title, kinds]) => {
                        const own = rows.filter((row) => kinds.includes(row.kind)).sort((a, b) => b.at - a.at);
                        return own.length === 0 ? null : (
                            <section key={title} aria-label={title}>
                                <h3>{title}</h3>
                                <ul>
                                    {own.map((row) => (
                                        <Row key={row.sessionId} row={row} to={to} />
                                    ))}
                                </ul>
                            </section>
                        );
                    })}
                </div>
                <footer>
                    <span>{others.length > 0 && t.overview.also(others.join(', '))}</span>
                    <span>{t.overview.availableAgainLaterThroughOverview}</span>
                </footer>
            </div>
        </Modal>
    );
}
