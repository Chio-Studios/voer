import { hasMainKey } from '../lib/keys.ts';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import type { GitHubLabel, IssueDraft } from '../../shared/github.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortRepo } from '../lib/github-text.ts';
import { notice, setState, useStore } from '../lib/store.ts';
import { useWorkspace } from '../workspace/useWorkspace.ts';
import { emptyDraft, keepDraft, savedDraft } from './issue-draft.ts';
import { tint } from './parts.tsx';
import { Button } from '../ui/Button.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { Select } from '../ui/Select.tsx';
import { byAlphabet } from '../../shared/words.ts';
import { t } from '../../texts/index.ts';

/** The repo of the open session, otherwise the one used last. */
function useNearRepo(): string {
    const view = useStore((state) => state.view);
    const projects = useStore((state) => state.data.projects);
    const own = useStore((state) => state.data.github.own);
    const { repos } = useWorkspace(view);
    const workspace = useStore((state) => state.data.settings.workspace);
    const near = repos.filter((path) => path !== workspace).flatMap((path) => projects.find((project) => project.path === path)?.github || []);
    return near.find((repo) => own.includes(repo)) ?? '';
}

function LabelPicker({ repo, chosen, onChange }: { repo: string; chosen: string[]; onChange: (labels: string[]) => void }) {
    const [labels, setLabels] = useState<GitHubLabel[]>([]);
    useEffect(() => {
        let isCurrent = true;
        setLabels([]);
        if (repo) void attempt(() => api.request('repoLabels', repo)).then((found) => isCurrent && setLabels(found ?? []));
        return () => {
            isCurrent = false;
        };
    }, [repo]);
    if (labels.length === 0) return null;
    return (
        <div className="issue-labels" role="group" aria-label={t.project.labels}>
            <span>{t.project.labels}</span>
            {labels.map(({ name, color }) => (
                <Button key={name} className="gh-tag" style={tint(color)} aria-pressed={chosen.includes(name)} onClick={() => onChange(chosen.includes(name) ? chosen.filter((entry) => entry !== name) : [...chosen, name])}>
                    {name}
                </Button>
            ))}
        </div>
    );
}

const close = () => setState({ overlay: null });

/** A started text stays when closing. */
export function IssueModal() {
    const own = useStore((state) => state.data.github.own);
    const near = useNearRepo();
    const [draft, setDraft] = useState<IssueDraft>(() => savedDraft(near));
    const [isSending, setSending] = useState(false);
    const repos = useMemo(() => own.toSorted((a, b) => byAlphabet(shortRepo(a), shortRepo(b))), [own]);
    const repo = repos.includes(draft.repo) ? draft.repo : '';
    const isReady = draft.title.trim() !== '' && repo !== '' && !isSending;
    const change = (patch: Partial<IssueDraft>) => {
        const next = { ...draft, ...patch };
        setDraft(next);
        keepDraft(next);
    };
    const send = async () => {
        if (!isReady) return;
        setSending(true);
        const made = await attempt(() => api.request('createIssue', { ...draft, repo }));
        setSending(false);
        if (!made) return;
        keepDraft(emptyDraft(repo));
        notice(t.project.issueCreatedIn(made.number, shortRepo(repo)));
        close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Enter' || !hasMainKey(event)) return;
        event.preventDefault();
        void send();
    };
    return (
        <Modal label={t.project.newIssue} onClose={close}>
            <form
                className="modal issue-form"
                onKeyDown={onKeyDown}
                onSubmit={(event) => {
                    event.preventDefault();
                    void send();
                }}
            >
                <ModalHeader title={t.project.newIssue} onClose={close} />
                <div className="issue-fields scroll">
                    <label>
                        {t.project.project2}
                        <Select value={repo} empty={repos.length > 0 ? t.project.chooseAProject : t.project.noProjectWithWriteAccess} disabled={isSending} options={repos.map((name) => ({ value: name, label: name }))} onChange={(chosen) => change({ repo: chosen, labels: [] })} />
                    </label>
                    <label>
                        {t.project.title}
                        <input autoFocus maxLength={256} placeholder={t.project.whatIsItAbout} disabled={isSending} value={draft.title} onChange={(event) => change({ title: event.target.value })} />
                    </label>
                    <label>
                        {t.project.description}
                        <textarea className="scroll" placeholder={t.project.optionalMarkdownWorks} rows={8} disabled={isSending} value={draft.body} onChange={(event) => change({ body: event.target.value })} />
                    </label>
                    <LabelPicker repo={repo} chosen={draft.labels} onChange={(labels) => change({ labels })} />
                </div>
                <footer>
                    <span className="faint">{t.project.enterInTheTitle}</span>
                    <Button onClick={close}>{t.project.cancel}</Button>
                    <Button icon="plus" type="submit" variant="primary" disabled={!isReady}>
                        {isSending ? t.project.creating : t.project.create}
                    </Button>
                </footer>
            </form>
        </Modal>
    );
}
