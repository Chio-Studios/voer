import { useEffect, useState } from 'react';
import { ruleOf, type PushBranch, type PushProject, type PushRule } from '../../shared/push.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count, daysAgo } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { CheckInput } from '../ui/CheckInput.tsx';
import { Select } from '../ui/Select.tsx';
import { branchNote, canPush, keyOf, projectText, type BranchNote } from './plan.ts';
import type { PushProgress } from './usePush.ts';
import { t } from '../../texts/index.ts';

const RULES: { value: PushRule; label: string }[] = [
    { value: 'live', get label() { return t.project.aPushGoesLive2; } },
    { value: 'safe', get label() { return t.project.aPushDoesNotGo; } },
    { value: 'never', get label() { return t.project.neverPushThisRepo; } },
];

interface PushRowProps {
    project: PushProject;
    now: number;
    chosen: Set<string>;
    progress: Map<string, PushProgress>;
    isBusy: boolean;
    showsCommits: boolean;
    onChoose: (keys: string[], isOn: boolean) => void;
    onRule: (key: string, rule: PushRule | undefined) => void;
}

function Note({ note }: { note: BranchNote }) {
    return <em data-tone={note.tone}>{note.text}</em>;
}

function Outcome({ progress }: { progress: PushProgress }) {
    if (progress.state !== 'done') return <em data-tone="plain">{progress.state === 'running' ? t.project.uploading2 : t.project.waiting}</em>;
    return <em data-tone={progress.error ? 'alert' : 'done'}>{progress.error || t.project.savedOnGithub}</em>;
}

function Commits({ project, branch, isRuleOff, onRule }: { project: PushProject; branch: PushBranch; isRuleOff: boolean; onRule: PushRowProps['onRule'] }) {
    const [commits, setCommits] = useState<{ subject: string; at: number }[]>();
    const rule = useStore((state) => ruleOf(state.data.settings.pushRules, project.repo, branch.name));
    useEffect(() => {
        let isCurrent = true;
        void attempt(() => api.request('pushCommits', project.path, branch.name)).then((found) => isCurrent && setCommits(found ?? []));
        return () => {
            isCurrent = false;
        };
    }, [project.path, branch.name, branch.head]);
    const change = (next: PushRule | '') => onRule(next === 'never' ? project.repo : `${project.repo}:${branch.name}`, next || undefined);
    return (
        <div className="push-commits">
            <ul className="scroll">
                {commits?.map((commit, index) => (
                    <li key={index}>
                        {commit.subject} <small>{daysAgo(commit.at)}</small>
                    </li>
                ))}
                {commits && branch.commits > commits.length && <li>{t.project.and} {branch.commits - commits.length} {t.project.older}</li>}
            </ul>
            {project.repo && (
                <Select aria-label={t.project.whatAPushToDoes(branch.name)} disabled={isRuleOff} value={rule ?? ''} empty={branch.live === 'yes' && !rule ? t.project.detectedGoesLive(branch.liveSign) : t.project.detectAutomaticallyWhetherItGoes} options={RULES} onChange={change} />
            )}
        </div>
    );
}

interface BranchRowProps {
    project: PushProject;
    branch: PushBranch;
    now: number;
    progress: PushProgress | undefined;
    isOn: boolean;
    isOff: boolean;
    showsCommits: boolean;
    onChoose: (isOn: boolean) => void;
    onRule: PushRowProps['onRule'];
}

function BranchRow({ project, branch, now, progress, isOn, isOff, showsCommits, onChoose, onRule }: BranchRowProps) {
    const [isOpen, setOpen] = useState(false);
    const isShown = isOpen || (showsCommits && isOn);
    const note = branchNote(branch);
    return (
        <li>
            <div>
                <CheckInput aria-label={t.project.select(branch.name)} disabled={isOff} isOn={isOn} onChange={onChoose} />
                <Button variant="link" className="push-name" aria-expanded={isShown} title={t.project.viewCommits} onClick={() => setOpen(!isOpen)}>
                    {branch.name}
                </Button>
                <span>
                    {count(branch.commits, t.project.commit, t.project.commits)}, {daysAgo(branch.lastCommitAt, now)}
                </span>
                {progress ? <Outcome progress={progress} /> : note && <Note note={note} />}
            </div>
            {isShown && <Commits project={project} branch={branch} isRuleOff={progress?.state === 'running'} onRule={onRule} />}
        </li>
    );
}

export function PushRow({ project, now, chosen, progress, isBusy, showsCommits, onChoose, onRule }: PushRowProps) {
    const { path, name, repo, branches, isForeign } = project;
    const [isOpen, setOpen] = useState(false);
    const [only] = branches;
    const isSingle = branches.length === 1 && only !== undefined;
    const possible = branches.filter((branch) => canPush(project, branch) && progress.get(keyOf(path, branch.name))?.state !== 'done').map((branch) => keyOf(path, branch.name));
    const picked = possible.filter((key) => chosen.has(key));
    const own = isSingle ? progress.get(keyOf(path, only.name)) : undefined;
    const note = isForeign ? { text: t.project.noWriteAccessKnown, tone: 'open' as const } : isSingle ? branchNote(only) : undefined;
    const isShown = isOpen || (showsCommits && picked.length > 0);
    return (
        <li className="push-row">
            <div>
                <CheckInput aria-label={t.project.select(name)} disabled={isBusy || possible.length === 0} isOn={picked.length > 0 && picked.length === possible.length} isPartly={picked.length > 0} onChange={(isOn) => {
                    onChoose(possible, isOn);
                    if (!isSingle) setOpen(true);
                }} />
                <Button variant="link" className="push-name" aria-expanded={isShown} title={t.project.viewCommits} onClick={() => setOpen(!isOpen)}>
                    {name}
                </Button>
                <span>{projectText(project, now)}</span>
                {own ? <Outcome progress={own} /> : note ? <Note note={note} /> : isSingle ? <em data-tone="plain">{repo}</em> : (
                    <Button variant="link" className="push-more" aria-expanded={isShown} onClick={() => setOpen(!isOpen)}>
                        {picked.length > 0 ? t.project.ofBranches(picked.length, branches.length) : t.project.selectBranches} {isShown ? '▴' : '▾'}
                    </Button>
                )}
            </div>
            {isShown && isSingle && <Commits project={project} branch={only} isRuleOff={isBusy} onRule={onRule} />}
            {isShown && !isSingle && (
                <ul className="push-branches">
                    {branches.map((branch) => {
                        const key = keyOf(path, branch.name);
                        return <BranchRow key={branch.name} project={project} branch={branch} now={now} progress={progress.get(key)} isOn={chosen.has(key)} isOff={isBusy || !possible.includes(key)} showsCommits={showsCommits} onChoose={(isOn) => onChoose([key], isOn)} onRule={onRule} />;
                    })}
                </ul>
            )}
        </li>
    );
}
