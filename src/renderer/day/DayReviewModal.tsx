import { useEffect, useMemo, useState } from 'react';
import { dayOf, type ClosedIssue, type DayReview } from '../../shared/day.ts';
import type { DayProject } from '../../shared/types.ts';
import { showSession, showView } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { projectColor } from '../lib/colors.ts';
import { count, dayText } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { Markdown } from '../lib/markdown.tsx';
import { setState, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { waitingItems } from '../lib/waiting.ts';
import { unsavedNote, unsavedProjects } from '../overview/facts.ts';
import { Part } from '../overview/Part.tsx';
import { openSettings } from '../settings/open.ts';
import { Button } from '../ui/Button.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { Quiet, Row } from '../widgets/Widget.tsx';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

const close = () => setState({ overlay: null });

function useColors(): (path: string) => string {
    const { projects, settings } = useStore((state) => state.data);
    return (path) => projectColor({ projects, settings }, path) ?? 'var(--fg3)';
}

function CommitPart({ days }: { days: DayProject[] }) {
    const colorOf = useColors();
    const busy = days.filter((day) => day.commits.length > 0);
    const amount = busy.reduce((sum, day) => sum + day.commits.length, 0);
    return (
        <Part title={t.overview.finished} fact={count(amount, t.overview.commit, t.overview.commits)}>
            {busy.length === 0 && <Quiet>{t.overview.noCommitYetToday}</Quiet>}
            {busy.map(({ path, name, commits }) => (
                <div key={path} className="day-commits">
                    <h4>
                        <i className="dot" style={{ background: colorOf(path) }} />
                        {name} <small>{commits.length}</small>
                    </h4>
                    <ul>
                        {commits.map((commit, index) => (
                            <li key={index}>{commit}</li>
                        ))}
                    </ul>
                </div>
            ))}
        </Part>
    );
}

function IssuePart({ closed }: { closed: ClosedIssue[] }) {
    const approvals = useStore((state) => state.data.approvals);
    const today = dayOf(Date.now());
    const passed = approvals.filter((entry) => entry.state === 'passed' && entry.decidedAt && dayOf(entry.decidedAt) === today);
    if (closed.length + passed.length === 0) return null;
    return (
        <Part title={t.overview.closedAndApproved} fact={count(closed.length, t.overview.issue, t.overview.issues)}>
            <ul>
                {closed.map((issue) => (
                    <Row key={issue.url} title={`#${issue.number} ${issue.title}`} note={issue.repo.split('/')[1]} onClick={() => openUrl(issue.url)} />
                ))}
                {passed.map(({ id, title }) => (
                    <Row key={id} title={title} note={t.overview.wasApproved} />
                ))}
            </ul>
        </Part>
    );
}

function SessionPart({ days }: { days: DayProject[] }) {
    const colorOf = useColors();
    const sessions = days.flatMap((day) => day.sessions.map((session) => ({ ...session, path: day.path, project: day.name })));
    return (
        <Part title={t.overview.sessions} fact={String(sessions.length)}>
            {sessions.length === 0 && <Quiet>{t.overview.noSessionHasRunYet}</Quiet>}
            <ul>
                {sessions.map(({ id, title, path, project }) => (
                    <Row key={id} mark={<i className="dot" style={{ background: colorOf(path) }} />} title={title} note={project} onClick={() => showSession(id)} />
                ))}
            </ul>
        </Part>
    );
}

function OpenPart() {
    const { sessions, remotes, terminals, github, projects, approvals } = useStore((state) => state.data);
    const colorOf = useColors();
    const waiting = useMemo(() => waitingItems({ sessions, remotes, terminals, github }), [sessions, remotes, terminals, github]);
    const unsaved = useMemo(() => unsavedProjects(projects), [projects]);
    const toCheck = approvals.filter((entry) => entry.state === 'open').length;
    return (
        <Part title={t.overview.open2}>
            {waiting.length + unsaved.length + toCheck === 0 && <Quiet>{t.overview.nothingIsWaitingEverything}</Quiet>}
            <ul>
                {toCheck > 0 && <Row mark={<i className="dot asks" />} title={t.overview.toApprove(toCheck)} note={t.overview.lookAtIt} onClick={() => setState({ overlay: 'approvals' })} />}
                {waiting.map(({ key, title, reason, mark, view, pull }) => (
                    <Row key={key} mark={<StateSign state={mark} />} title={title} note={reason} onClick={() => (view ? showView(view) : pull && openUrl(pull.url))} />
                ))}
                {unsaved.map((project) => (
                    <Row key={project.path} mark={<i className="dot" style={{ background: colorOf(project.path) }} />} title={project.name} note={unsavedNote(project)} onClick={() => showView({ kind: 'project', id: project.path })} />
                ))}
            </ul>
        </Part>
    );
}

function Written({ review }: { review: DayReview }) {
    const hasFolder = useStore((state) => state.data.settings.dayFolder !== '');
    if (!hasFolder)
        return (
            <div className="day-written scroll">
                <h4>{t.overview.ownReview}</h4>
                <p>{t.overview.ownReviewNote}</p>
                <Button icon="settings" onClick={() => openSettings('day')}>{t.overview.chooseReviewFolder}</Button>
            </div>
        );
    return (
        <div className="day-written scroll">
            {review.text ? <Markdown source={review.text} onLink={openUrl} /> : <Quiet>{t.overview.noReviewHasBeenWritten} {review.path || t.overview.theFile} {t.overview.isThereItShowsUp}</Quiet>}
        </div>
    );
}

/** On the left the written review, on the right what the app itself knows about the day. */
export function DayReviewModal() {
    const [review, setReview] = useState<DayReview>();
    const [error, setError] = useState('');
    useEffect(() => {
        void api.request('dayReview').then(setReview, (reason: unknown) => setError(errorText(reason)));
    }, []);
    return (
        <Modal label={t.overview.dayReview} onClose={close}>
            <div className="modal overview day-review">
                <ModalHeader title={t.overview.dayReview2(dayText(review?.date ?? dayOf(Date.now())))} onClose={close} isFocused />
                {!review && <div className="day-loading">{error ? <Quiet>{error}</Quiet> : <Loading />}</div>}
                {review && (
                    <div className="review-columns">
                        <Written review={review} />
                        <div className="overview-parts scroll">
                            {review.errors.length > 0 && <Part title={t.overview.missing}>{review.errors.map((entry) => <Quiet key={entry}>{entry}</Quiet>)}</Part>}
                            <CommitPart days={review.projects} />
                            <IssuePart closed={review.closed} />
                            <OpenPart />
                            <SessionPart days={review.projects} />
                        </div>
                    </div>
                )}
                <footer>
                    <Button icon="overview" onClick={() => setState({ overlay: 'overview' })}>{t.overview.toTheOverview}</Button>
                </footer>
            </div>
        </Modal>
    );
}
