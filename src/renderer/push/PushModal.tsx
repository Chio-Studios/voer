import { useEffect, useMemo, useState } from 'react';
import type { PushProject } from '../../shared/push.ts';
import { count } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { setState, useStore } from '../lib/store.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Quiet } from '../widgets/Widget.tsx';
import { groupPlan } from './plan.ts';
import { PushRow } from './PushRow.tsx';
import { usePush } from './usePush.ts';
import { t } from '../../texts/index.ts';

const FEW = 5;
const SURE_FOR = 6000;
const close = () => setState({ overlay: null, pushOnly: '' });

export const openPush = (only = '') => setState({ overlay: 'push', pushOnly: only });

function Blocked({ projects, isBusy, onFree }: { projects: PushProject[]; isBusy: boolean; onFree: (repo: string) => void }) {
    const locked = projects.filter((project) => project.blocked === 'rule');
    const elsewhere = projects.filter((project) => project.blocked === 'remote');
    return (
        <>
            {locked.map((project) => (
                <p key={project.path} className="push-blocked">
                    {project.name} {t.project.isLockedAndNeverGets}
                    <Button variant="link" disabled={isBusy} onClick={() => onFree(project.repo)}>
                        {t.project.unlock}
                    </Button>
                </p>
            ))}
            {elsewhere.length > 0 && <p className="push-blocked">{t.project.notOnGithub} {elsewhere.map((project) => project.name).join(', ')}</p>}
        </>
    );
}

/** Save commits that are only on this Mac to GitHub. */
export function PushModal() {
    const only = useStore((state) => state.pushOnly);
    const { shown, chosen, picked, progress, isBusy, choose, push, setRule } = usePush(only);
    const [isAll, setAll] = useState(false);
    const [showsCommits, setShowsCommits] = useState(false);
    const [isSure, setSure] = useState(false);
    const [now] = useState(Date.now);
    const groups = useMemo(() => groupPlan(shown ?? []), [shown]);
    const live = picked.filter(({ branches }) => branches.some((branch) => branch.live !== 'no'));
    const selection = picked.map(({ project, branches }) => `${project.path} ${branches.map((branch) => branch.head).join()}`).join();
    // The confirmation only applies to exactly this selection and not forever.
    useEffect(() => {
        setSure(false);
    }, [selection]);
    useEffect(() => {
        if (!isSure) return;
        const timer = setTimeout(() => setSure(false), SURE_FOR);
        return () => clearTimeout(timer);
    }, [isSure]);
    const checking = picked.filter(({ project }) => project.hasOwnCheck).map(({ project }) => project.name);
    const results = [...progress.values()].flatMap((entry) => (entry.state === 'done' ? [entry.error] : []));
    const failed = results.filter(Boolean).length;
    const go = () => {
        if (live.length > 0 && !isSure) return setSure(true);
        setSure(false);
        void push(live.length > 0);
    };
    const row = (project: PushProject) => <PushRow key={project.path} project={project} now={now} chosen={chosen} progress={progress} isBusy={isBusy} showsCommits={showsCommits} onChoose={choose} onRule={(key, rule) => void setRule(key, rule)} />;
    const easy = isAll || groups.easy.length <= FEW + 1 ? groups.easy : groups.easy.slice(0, FEW);
    const amount = (shown ?? []).length;
    return (
        <Modal label={t.project.pushUnpushedWork} onClose={close}>
            <div className="modal push">
                <header>
                    <h2>{t.project.pushUnpushedWork}</h2>
                    {amount > 0 && <small>{amount === 1 ? t.project.n1ProjectHas : t.project.projectsHave(amount)} {t.project.commits2}</small>}
                    <CloseButton autoFocus onClick={close} />
                </header>
                <div className="push-parts scroll">
                    {!shown && <Loading rows={6} />}
                    {shown && amount === 0 && <Quiet>{t.project.everythingIsSavedOnGithub}</Quiet>}
                    {groups.decide.length > 0 && (
                        <section aria-label={t.project.decideYourself}>
                            <h3>{t.project.decideYourself}</h3>
                            <ul>{groups.decide.map(row)}</ul>
                        </section>
                    )}
                    {groups.easy.length > 0 && (
                        <section aria-label={t.project.safeToPush}>
                            <h3>{t.project.safeToPush}</h3>
                            <ul>{easy.map(row)}</ul>
                            {easy.length < groups.easy.length && (
                                <Button variant="link" className="push-all" onClick={() => setAll(true)}>
                                    {groups.easy.length - easy.length} {t.project.showMore}
                                </Button>
                            )}
                        </section>
                    )}
                    <Blocked projects={groups.blocked} isBusy={isBusy} onFree={(repo) => void setRule(repo, undefined)} />
                </div>
                <footer>
                    <span role="status">
                        {isSure ? t.project.mayGoLiveAtOnce(live.map(({ project }) => project.name).join(', ')) : results.length > 0 && !isBusy ? t.project.saved3(results.length - failed, failed > 0 ? t.project.failed(failed) : '') : t.project.onlyUploadsOverwritesNothing}
                        {checking.length > 0 && !(results.length > 0 && !isBusy) && ` ${t.project.ownChecksRun(checking.join(', '))}`}
                    </span>
                    {only && <Button icon="overview" onClick={() => setState({ pushOnly: '' })}>{t.project.allProjects}</Button>}
                    <Button icon="note" aria-pressed={showsCommits} disabled={picked.length === 0} onClick={() => setShowsCommits(!showsCommits)}>
                        {t.project.viewCommits}
                    </Button>
                    <Button icon="upload" variant={isSure ? 'danger' : 'primary'} disabled={isBusy || picked.length === 0} onClick={go}>
                        {isBusy ? t.project.uploading : isSure ? t.project.pushAnyway : picked.length === 0 ? t.project.push2 : t.project.push(count(picked.length, t.project.project, t.project.projects))}
                    </Button>
                </footer>
            </div>
        </Modal>
    );
}
