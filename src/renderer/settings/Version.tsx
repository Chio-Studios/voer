import { useEffect, useMemo, useRef } from 'react';
import { compareVersions } from '../../shared/claude-version.ts';
import type { Release, UpdateState } from '../../shared/desk.ts';
import type { Settings } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count, shortPath, when } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { Markdown } from '../lib/markdown.tsx';
import { useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { useUpdate } from '../lib/useLive.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Field, Switch } from '../ui/Field.tsx';
import type { IconName } from '../ui/Icon.tsx';
import { t } from '../../texts/index.ts';

type Action = 'buildUpdate' | 'stopBuild' | 'openTest' | 'discardUpdate' | 'applyUpdate' | 'cancelApply' | 'lookForUpdate' | 'downloadUpdate' | 'stopDownload' | 'forgetUpdate';
const ask = (action: Action) => void attempt(() => api.request(action));

const PHASES: Record<UpdateState['phase'], string> = {
    idle: '',
    get building() { return t.settings.checksAndBuildsAfter; },
    get downloading() { return t.settings.downloadIsChecked; },
    get failed() { return t.settings.theBuildFailedYourApp; },
    get built() { return t.settings.builtYouCanLook; },
    get testing() { return t.settings.theTestVersionIsOpen; },
    get waiting() { return t.settings.waitsUntilNoSession; },
};

function ActionButton({ action, label, icon, isPrimary = false }: { action: Action; label: string; icon?: IconName; isPrimary?: boolean }) {
    return (
        <Button icon={icon} variant={isPrimary ? 'primary' : undefined} onClick={() => ask(action)}>
            {label}
        </Button>
    );
}

/** Which sessions the swap is waiting for, by name. */
function WaitingFor() {
    const sessions = useStore((state) => state.data.sessions);
    const busy = useMemo(() => sessions.filter((session) => session.terminalId && session.state === 'busy').map((session) => session.title), [sessions]);
    return <>{busy.length > 0 ? t.settings.waitsFor(busy.join(', ')) : t.settings.startsInAMoment}</>;
}

function Buttons({ phase, isFromGitHub, hasRelease }: { phase: UpdateState['phase']; isFromGitHub: boolean; hasRelease: boolean }) {
    if (phase === 'building') return <ActionButton action="stopBuild" label={t.settings.cancel} />;
    if (phase === 'downloading') return <ActionButton action="stopDownload" label={t.settings.cancel} />;
    if (phase === 'waiting')
        return (
            <span className="chips">
                <ConfirmButton icon="play" label={t.settings.rightNow} onConfirm={() => void attempt(() => api.request('applyUpdate', true))} />
                <ActionButton action="cancelApply" label={t.settings.cancelTheSwitch} />
            </span>
        );
    if (phase === 'built' || phase === 'testing')
        return (
            <span className="chips">
                <ActionButton action="applyUpdate" icon="play" label={isFromGitHub ? t.settings.restartWithIt : t.settings.apply} isPrimary />
                {phase === 'built' && !isFromGitHub && <ActionButton action="openTest" label={t.settings.openTestVersion} />}
                <ActionButton action="discardUpdate" label={t.settings.discard} />
            </span>
        );
    if (!isFromGitHub) return <ActionButton action="buildUpdate" label={t.settings.buildAndTest} isPrimary />;
    return hasRelease ? <ActionButton action="downloadUpdate" icon="download" label={t.settings.download} isPrimary /> : <ActionButton action="lookForUpdate" icon="reload" label={t.settings.lookNow} />;
}

function Notes({ release }: { release: Release }) {
    return (
        <section className="release-notes">
            <h4>{t.settings.newInVersion(release.version)}</h4>
            {release.notes ? <Markdown source={release.notes} onLink={openUrl} /> : <p className="quiet">{t.settings.noNotes}</p>}
            <Button variant="link" onClick={() => openUrl(release.url)}>
                {t.settings.onGithub}
            </Button>
        </section>
    );
}

function LastSwap({ last }: { last: NonNullable<UpdateState['last']> }) {
    return (
        <Field title={last.isDone ? t.settings.updateWorked : t.settings.updateFailed} note={last.isDone ? undefined : t.settings.oldVersionIsBack}>
            <ActionButton action="forgetUpdate" icon="check" label={t.settings.gotIt} />
        </Field>
    );
}

function LookSwitch({ note }: { note: string }) {
    const isOn = useStore((state) => state.data.settings.updateCheck);
    return <Switch title={t.settings.lookForNewVersions} note={note} isOn={isOn} onChange={(updateCheck) => void attempt(() => api.request('saveSettings', { updateCheck } satisfies Partial<Settings>))} />;
}

const lastLooked = (checkedAt: number) => (checkedAt > 0 ? t.settings.lastLooked(when(checkedAt)) : '');

function FromGitHub({ update }: { update: UpdateState }) {
    const { phase, release, version, isSourceGone, checkedAt, progress, output, last } = update;
    const note = phase === 'waiting' ? <WaitingFor /> : phase === 'failed' ? output : phase === 'built' ? output || t.settings.checkedAndReady : phase === 'downloading' ? t.settings.percentLoaded(Math.round(progress * 100)) : lastLooked(checkedAt);
    return (
        <>
            {last && <LastSwap last={last} />}
            {last?.isDone && last.release && <Notes release={last.release} />}
            <Field title={isSourceGone ? t.settings.versionBuiltHere(version) : t.settings.versionFromGithub(version)} note={isSourceGone ? t.settings.sourceIsGone : t.settings.versionFromGithubNote} />
            <Field title={release ? t.settings.versionIsThere(release.version) : checkedAt > 0 ? t.settings.nothingNewerKnown : t.settings.notLookedYet} note={note}>
                <Buttons phase={phase} isFromGitHub hasRelease={release !== undefined} />
            </Field>
            {release && <Notes release={release} />}
            <LookSwitch note={t.settings.lookForNewVersionsNote} />
        </>
    );
}

function WaysToGetIt({ place }: { place: string }) {
    return (
        <>
            {t.settings.byBuilding}
            <br />
            {place.startsWith('/Applications/') ? t.settings.byReplacing : t.settings.byChanging(place)}
        </>
    );
}

/** Whether there is a newer version on GitHub than the one built here, and how to get it. */
function NewerOnGitHub({ update }: { update: UpdateState }) {
    const home = useStore((state) => state.data.home);
    const { release, checkedAt, sourceVersion, phase, place } = update;
    if (!release)
        return (
            <Field title={checkedAt > 0 ? t.settings.nothingNewerOnGithub : t.settings.notLookedYet} note={lastLooked(checkedAt)}>
                <ActionButton action="lookForUpdate" icon="reload" label={t.settings.lookNow} />
            </Field>
        );
    const isInSource = sourceVersion !== '' && compareVersions(sourceVersion, release.version) >= 0;
    const isResting = phase === 'idle' || phase === 'failed';
    return (
        <>
            <Field title={t.settings.newerOnGithub(release.version)} note={isResting && (isInSource ? t.settings.sourceIsReady : <WaysToGetIt place={shortPath(place, home)} />)} />
            <Notes release={release} />
        </>
    );
}

function FromSource({ update }: { update: UpdateState }) {
    const home = useStore((state) => state.data.home);
    const end = useRef<HTMLPreElement>(null);
    const { phase, commits, changed, source, version, output, last } = update;
    useEffect(() => {
        if (end.current) end.current.scrollTop = end.current.scrollHeight;
    }, [output]);
    const news = [commits.length > 0 && count(commits.length, t.settings.newCommit, t.settings.newCommits), changed > 0 && t.settings.notCommitted(count(changed, t.settings.changedFile, t.settings.changedFiles))].filter(Boolean).join(', ');
    return (
        <>
            {last && <LastSwap last={last} />}
            <Field title={t.settings.versionBuiltHere(version)} note={t.settings.versionBuiltHereNote(shortPath(source, home))} />
            <NewerOnGitHub update={update} />
            <Field title={news ? t.settings.inTheSource(news) : t.settings.nothingNewInTheSource} note={phase === 'waiting' ? <WaitingFor /> : PHASES[phase] || t.settings.whatBuildingDoes}>
                <Buttons phase={phase} isFromGitHub={false} hasRelease={false} />
            </Field>
            {commits.length > 0 && (
                <ul className="version-news">
                    {commits.map((commit, index) => (
                        <li key={index}>{commit}</li>
                    ))}
                </ul>
            )}
            {output && phase !== 'waiting' && (
                <pre ref={end} className="version-output scroll">
                    {output}
                </pre>
            )}
            <LookSwitch note={t.settings.onlyLooksNote} />
        </>
    );
}

export function Version() {
    const update = useUpdate();
    if (!update) return <Loading rows={3} />;
    if (update.role === 'test') return <p className="lead">{t.settings.thisIsTheTestVersion}</p>;
    if (update.role === 'source') return <p className="lead">{t.settings.thisAppRunsStraight}</p>;
    return update.source ? <FromSource update={update} /> : <FromGitHub update={update} />;
}
