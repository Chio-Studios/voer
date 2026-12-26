import { useCallback, useEffect, useMemo, useState } from 'react';
import type { MailState } from '../../shared/desk.ts';
import type { WidgetEntry } from '../../shared/widgets.ts';
import { showView } from '../lib/actions.ts';
import { api, errorText } from '../lib/api.ts';
import { projectColor } from '../lib/colors.ts';
import { clock, count } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { setState, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { pullReason } from '../lib/waiting.ts';
import { openSettings } from '../settings/open.ts';
import { useRefresh } from '../widgets/entry.ts';
import { titleOf } from '../widgets/kinds.ts';
import { Quiet, Row } from '../widgets/Widget.tsx';
import { keptReport } from '../away/useAway.ts';
import { Part, QuietParts } from './Part.tsx';
import { openPush } from '../push/PushModal.tsx';
import { PlanPart } from '../day/PlanPart.tsx';
import { issueGroups, isUrgent, unsavedNote, unsavedProjects } from './facts.ts';
import { isMorningOn, setMorning } from './morning.ts';
import { Button } from '../ui/Button.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { t } from '../../texts/index.ts';

const EVDINA_EVERY = 5 * 60_000;
const MOST_ROWS = 12;
const close = () => setState({ overlay: null });

function GitPart() {
    const { projects, settings } = useStore((state) => state.data);
    const open = useMemo(() => unsavedProjects(projects), [projects]);
    const canPush = projects.some((project) => (project.branches?.unsaved ?? 0) > 0);
    return (
        <Part title={t.overview.onlyOnThisMac} fact={count(open.length, t.overview.project, t.overview.projects)} isQuiet={open.length === 0 && !canPush} tools={canPush && <Button icon="upload" onClick={() => openPush()}>{t.overview.push}</Button>}>
            <ul>
                {open.slice(0, MOST_ROWS).map((project) => (
                    <Row
                        key={project.path}
                        mark={<i className="dot" style={{ background: projectColor({ projects, settings }, project.path) ?? 'var(--fg3)' }} />}
                        title={project.name}
                        note={unsavedNote(project)}
                        onClick={() => {
                            close();
                            showView({ kind: 'project', id: project.path });
                        }}
                    />
                ))}
            </ul>
            {open.length > MOST_ROWS && <Quiet>{t.overview.and} {open.length - MOST_ROWS} {t.overview.more}</Quiet>}
        </Part>
    );
}

function GitHubPart() {
    const github = useStore((state) => state.data.github);
    const groups = useMemo(() => issueGroups(github.issues), [github.issues]);
    const pulls = github.pulls.flatMap((pull) => (pullReason(pull) ? [{ pull, reason: pullReason(pull) }] : []));
    return (
        <Part title="GitHub" fact={count(github.issues.length, t.overview.openIssue, t.overview.openIssues)} isQuiet={github.updatedAt > 0 && !github.error && github.issues.length + pulls.length === 0}>
            {github.error && <Quiet>{github.error}</Quiet>}
            {!github.updatedAt && !github.error && <Loading />}
            <ul>
                {pulls.map(({ pull, reason }) => (
                    <Row key={pull.url} mark={<i className="dot asks" />} title={`#${pull.number} ${pull.title}`} note={reason} onClick={() => openUrl(pull.url)} />
                ))}
            </ul>
            {groups.map(({ repo, amount, shown }) => (
                <div key={repo} className="overview-group">
                    <h4>
                        {repo.split('/')[1]} <small>{amount}</small>
                    </h4>
                    <ul>
                        {shown.map((issue) => (
                            <Row key={issue.url} title={`#${issue.number} ${issue.title}`} note={isUrgent(issue) ? t.overview.urgent : undefined} onClick={() => openUrl(issue.url)} />
                        ))}
                    </ul>
                </div>
            ))}
        </Part>
    );
}

function MailPart() {
    const [mails, setMails] = useState<MailState>();
    const [error, setError] = useState('');
    const [isLoading, setLoading] = useState(false);
    const load = (isForced: boolean) => {
        setLoading(true);
        setError('');
        void api
            .request('mails', isForced)
            .then(setMails, (reason: unknown) => setError(errorText(reason)))
            .finally(() => setLoading(false));
    };
    useEffect(() => load(false), []);
    return (
        <Part
            title={t.overview.mail}
            isQuiet={mails !== undefined && !error && mails.mails.length + mails.errors.length === 0}
            fact={mails ? t.overview.unread(mails.mails.length, clock(mails.at)) : ''}
            tools={
                (mails || error) && (
                    <Button icon="reload" disabled={isLoading} onClick={() => load(true)}>
                        {isLoading ? t.overview.checking : t.overview.reload}
                    </Button>
                )
            }
        >
            {!mails && !error && <Loading />}
            {error && <Quiet>{error}</Quiet>}
            {mails?.errors.map((entry) => <Quiet key={entry}>{entry}</Quiet>)}
            <ul>
                {mails?.mails.slice(0, MOST_ROWS).map((mail, index) => (
                    <Row key={index} title={mail.subject || t.overview.noSubject} note={mail.from} hint={t.overview.to(mail.from, mail.account, mail.subject)} />
                ))}
            </ul>
        </Part>
    );
}

function EvdinaPart({ entry }: { entry: WidgetEntry }) {
    const { data, error } = useRefresh(() => api.request('evdina', entry.id), EVDINA_EVERY, entry.id);
    const rows = (data?.products ?? []).flatMap((product) => [
        ...product.errors.map(({ title, count: times }) => ({ title, note: t.overview.errorX(product.name, times) })),
        ...product.tickets.map(({ title }) => ({ title, note: t.overview.ticket(product.name) })),
        ...product.feedback.map(({ title }) => ({ title, note: t.overview.feedback(product.name) })),
    ]);
    return (
        <Part title={titleOf(entry)} fact={data?.state === 'on' ? t.overview.open(rows.length) : ''} isQuiet={data?.state === 'on' && !error && rows.length === 0}>
            {error && <Quiet>{error}</Quiet>}
            {!data && !error && <Loading />}
            {data?.state === 'login' && <Quiet>{t.overview.notSignedInYouCan}</Quiet>}
            <ul>
                {rows.slice(0, MOST_ROWS).map(({ title, note }, index) => (
                    <Row key={index} title={title} note={note} />
                ))}
            </ul>
        </Part>
    );
}

/** The state in the morning, without Claude having to gather it. */
export function Overview() {
    const widgets = useStore((state) => state.data.settings.widgets);
    const hasMails = useStore((state) => state.data.settings.mailCommand.trim() !== '');
    const [quiet, setQuiet] = useState<string[]>([]);
    const report = useCallback((title: string, isQuiet: boolean) => setQuiet((known) => (known.includes(title) === isQuiet ? known : isQuiet ? [...known, title] : known.filter((entry) => entry !== title))), []);
    const [hasAway] = useState(() => keptReport() !== undefined);
    const [isMorning, setIsMorning] = useState(isMorningOn);
    return (
        <Modal label={t.overview.overview} onClose={close}>
            <div className="modal overview">
                <ModalHeader title={t.overview.overview} onClose={close} isFocused />
                <div className="overview-parts scroll">
                    <QuietParts value={report}>
                        <PlanPart />
                        <GitPart />
                        <GitHubPart />
                        {hasMails && <MailPart />}
                        {widgets.filter((entry) => entry.kind === 'evdina').map((entry) => (
                            <EvdinaPart key={entry.id} entry={entry} />
                        ))}
                    </QuietParts>
                </div>
                {quiet.length > 0 && <p className="overview-quiet">{t.overview.nothingOpen} {quiet.join(', ')}</p>}
                <footer>
                    <label>
                        <input
                            type="checkbox"
                            checked={isMorning}
                            onChange={(event) => {
                                setMorning(event.target.checked);
                                setIsMorning(event.target.checked);
                            }}
                        />
                        <span>{t.overview.showByItselfOnce}</span>
                    </label>
                    {!hasMails && (
                        <Button variant="link" onClick={() => openSettings('general')}>
                            {t.overview.setUpMail}
                        </Button>
                    )}
                    {hasAway && <Button icon="clock" onClick={() => setState({ overlay: 'away' })}>{t.overview.whileYouWereAway}</Button>}
                    <Button icon="note" onClick={() => setState({ overlay: 'day' })}>{t.overview.dayReview}</Button>
                </footer>
            </div>
        </Modal>
    );
}
