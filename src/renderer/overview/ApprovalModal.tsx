import { lastPart } from '../../shared/paths.ts';
import { hasMainKey } from '../lib/keys.ts';
import { useState } from 'react';
import { closesIssue, issueName, keepsIssuesOpen, type Approval } from '../../shared/approvals.ts';
import { attempt, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { projectColor } from '../lib/colors.ts';
import { when } from '../lib/format.ts';
import { getState, notice, setState, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { groupsOf, passAll, type ApprovalGroup } from './approval-groups.ts';
import { Quiet } from '../widgets/Widget.tsx';
import { t } from '../../texts/index.ts';

/** Started texts, so that nothing gets lost when closing. */
const drafts = new Map<string, string>();

function ReturnForm({ approval, onDone }: { approval: Approval; onDone: () => void }) {
    const { id } = approval;
    const [text, setText] = useState(() => drafts.get(id) ?? '');
    const [isBusy, setBusy] = useState(false);
    const write = (next: string) => {
        setText(next);
        drafts.set(id, next);
    };
    const send = async () => {
        if (!text.trim() || isBusy) return;
        setBusy(true);
        const terminal = await attempt(() => api.request('returnApproval', id, text));
        setBusy(false);
        if (!terminal) return;
        drafts.delete(id);
        onDone();
        notice(t.overview.nowInTheSessionsInput);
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
            <textarea aria-label={t.overview.whatIsNotRight} autoFocus rows={2} className="scroll" placeholder={t.overview.whatIsNotRight} value={text} disabled={isBusy} onChange={(event) => write(event.target.value)} />
            <div className="chips">
                <Button icon="send" type="submit" variant="primary" disabled={!text.trim() || isBusy}>
                    {t.overview.giveToTheSession}
                </Button>
                <Button onClick={onDone}>{t.overview.cancel}</Button>
            </div>
        </form>
    );
}

async function openApproval({ id, url }: Approval): Promise<void> {
    const terminal = await attempt(() => api.request('approvalTerminal', id));
    if (!terminal) return;
    showView({ kind: 'terminal', id: terminal.id });
    if (!url) return;
    const { panels, detached } = getState().data.settings;
    if (!panels.preview && !detached.includes('preview')) await attempt(() => api.request('saveSettings', { panels: { ...panels, preview: true } }));
    await attempt(() => api.request('showApprovalPage', id));
}

function ApprovalCard({ approval }: { approval: Approval }) {
    const { id, project, title, changes, check, url, issue, createdAt, state, feedback } = approval;
    const { projects, settings } = useStore((current) => current.data);
    const [isReturning, setReturning] = useState(() => Boolean(drafts.get(id)));
    const [isBusy, setBusy] = useState(false);
    const name = projects.find((entry) => entry.path === project)?.name ?? lastPart(project);
    const closes = closesIssue(approval, settings);
    const pass = async (closing: boolean) => {
        setBusy(true);
        const isDone = await attempt(() => api.request('passApproval', id, closing).then(() => true));
        setBusy(false);
        if (isDone) notice(closing && issue ? t.overview.approvedIsClosed(issueName(issue)) : t.overview.approved);
    };
    return (
        <li className="approval" data-state={state}>
            <header>
                <i className="dot" style={{ background: projectColor({ projects, settings }, project) ?? 'var(--fg3)' }} />
                <h4>{title}</h4>
                <small>
                    {name}, {when(createdAt)}
                </small>
                <CloseButton title={t.overview.removeWithoutApproving} aria-label={t.overview.remove(title)} onClick={() => void attempt(() => api.request('removeApproval', id))} />
            </header>
            <p>{changes}</p>
            <p className="approval-check">
                <b>{t.overview.howToCheckIt}</b> {check}
            </p>
            {state === 'returned' && (
                <p className="approval-feedback">
                    <b>{t.overview.sentBack2}</b> {feedback}
                </p>
            )}
            {isReturning ? (
                <ReturnForm approval={approval} onDone={() => setReturning(false)} />
            ) : (
                <div className="chips">
                    <Button icon="check" variant="primary" disabled={isBusy} onClick={() => void pass(closes)}>
                        {isBusy ? t.overview.oneMoment : closes && issue ? t.overview.okClose(issue.number) : t.overview.ok}
                    </Button>
                    <Button icon="reply" disabled={isBusy} onClick={() => setReturning(true)}>
                        {t.overview.notOk}
                    </Button>
                    <Button icon={url ? 'preview' : 'forward'} onClick={() => void openApproval(approval)}>{url ? t.overview.viewInThePreview : t.overview.toTheSession}</Button>
                    {issue && (
                        <Button variant="link" onClick={() => openUrl(`https://github.com/${issue.repo}/issues/${issue.number}`)}>
                            {issueName(issue)}
                        </Button>
                    )}
                    {issue && !closes && !keepsIssuesOpen(settings.keepIssuesOpen, issue.repo) && (
                        <Button variant="link" disabled={isBusy} onClick={() => void pass(true)}>
                            {t.overview.okClose(issue.number)}
                        </Button>
                    )}
                </div>
            )}
        </li>
    );
}

/** Whoever has long seen everything ticks it off in one go. */
function PassAll({ group: { open, closing } }: { group: ApprovalGroup }) {
    const [progress, setProgress] = useState<string>();
    const pass = async () => {
        const all = open.length;
        setProgress(t.overview.doneOf(0, all));
        const failed = await passAll(open, (id) => api.request('passApproval', id), (done) => setProgress(t.overview.doneOf(done, all)));
        setProgress(undefined);
        notice(failed > 0 ? t.overview.someStayedOpen(all - failed, failed) : t.overview.allApproved(all));
    };
    return (
        <>
            <small>{progress}</small>
            <ConfirmButton icon="check" label={t.overview.approveAll(open.length)} {...(closing > 0 ? { question: t.overview.reallyClosesIssues(closing) } : {})} isBusy={progress !== undefined} onConfirm={() => void pass()} />
        </>
    );
}

const close = () => setState({ overlay: null });

/** What has been built and is waiting for an OK, from all projects. */
export function ApprovalModal() {
    const approvals = useStore((state) => state.data.approvals);
    const open = approvals.filter((entry) => entry.state === 'open');
    const returned = approvals.filter((entry) => entry.state === 'returned');
    const { projects, settings } = useStore((state) => state.data);
    const groups = groupsOf(approvals, settings);
    return (
        <Modal label={t.overview.approvals} onClose={close}>
            <div className="modal approvals">
                <ModalHeader title={t.overview.approvals} onClose={close} isFocused />
                {open.length + returned.length === 0 ? (
                    <Quiet>{t.overview.everythingApprovedThisShows}</Quiet>
                ) : (
                    <ul className="scroll">
                        {groups.flatMap((group) => [
                            <li key={group.project} className="approval-group">
                                <h3>{projects.find((entry) => entry.path === group.project)?.name ?? lastPart(group.project)}</h3>
                                {group.open.length > 1 && <PassAll group={group} />}
                            </li>,
                            ...group.open.map((approval) => <ApprovalCard key={approval.id} approval={approval} />),
                        ])}
                        {returned.map((approval) => (
                            <ApprovalCard key={approval.id} approval={approval} />
                        ))}
                    </ul>
                )}
                <footer>{[t.overview.toCheck(open.length), returned.length > 0 && t.overview.sentBack(returned.length)].filter(Boolean).join(', ')}</footer>
            </div>
        </Modal>
    );
}
