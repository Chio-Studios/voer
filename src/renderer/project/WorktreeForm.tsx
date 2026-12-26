import { useState, type FormEvent } from 'react';
import type { ProjectBranch } from '../../shared/project.ts';
import { attempt, showBeside, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { notice, useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { Select } from '../ui/Select.tsx';
import { issueIn } from './facts.ts';
import { t } from '../../texts/index.ts';

interface WorktreeFormProps {
    project: string;
    github: string;
    branches: ProjectBranch[];
    isBeside: boolean;
    onDone: () => void;
}

export function WorktreeForm({ project, github, branches, isBeside, onDone }: WorktreeFormProps) {
    const issues = useStore((state) => state.data.github.issues);
    const [name, setName] = useState('');
    const [base, setBase] = useState('');
    const [isBusy, setBusy] = useState(false);
    const task = issueIn(name, issues, github);
    const isUnknownIssue = /^\s*#\d+\s*$/.test(name) && !task;
    const make = async (startsClaude: boolean) => {
        if (!name.trim() || isUnknownIssue || isBusy) return;
        setBusy(true);
        const made = await attempt(() => api.request('makeWorktree', { project, name, base, startsClaude, ...(task ? { task } : {}) }));
        setBusy(false);
        if (!made) return;
        onDone();
        if (!made.terminal) return notice(t.project.worktreeCreated);
        const view = { kind: 'terminal', id: made.terminal.id } as const;
        if (isBeside) showBeside(view);
        else showView(view);
    };
    const submit = (event: FormEvent) => {
        event.preventDefault();
        void make(true);
    };
    return (
        <form className="worktree-form" onSubmit={submit}>
            <label>
                {t.project.nameOrIssue}
                <input autoFocus list="worktree-issues" value={name} placeholder={t.project.cartOr42} spellCheck={false} disabled={isBusy} onChange={(event) => setName(event.target.value)} />
                <datalist id="worktree-issues">
                    {issues.filter((issue) => issue.repo === github).map((issue) => (
                        <option key={issue.number} value={`#${issue.number} ${issue.title}`} />
                    ))}
                </datalist>
            </label>
            <label>
                {t.project.basedOn}
                <Select value={base} options={[{ value: '', label: t.project.mainBranch }, ...branches.filter((branch) => branch.state !== 'gone').map((branch) => ({ value: branch.name, label: branch.name }))]} onChange={setBase} />
            </label>
            <div className="chips">
                <Button icon="plus" disabled={!name.trim() || isUnknownIssue || isBusy} onClick={() => void make(false)}>
                    {t.project.onlyCreate}
                </Button>
                <Button icon="play" type="submit" variant="primary" disabled={!name.trim() || isUnknownIssue || isBusy}>
                    {isBusy ? t.project.creating : t.project.createAndStartClaude}
                </Button>
                <Button onClick={onDone}>{t.project.cancel}</Button>
            </div>
            <small>{isUnknownIssue ? t.project.thisIssueIsNotOpen : t.project.itsOwnFolder}</small>
        </form>
    );
}
