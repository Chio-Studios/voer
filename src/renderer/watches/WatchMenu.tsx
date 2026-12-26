import { useState } from 'react';
import type { GitHubPull } from '../../shared/github.ts';
import { watchResult, watchTitle } from '../../shared/watch-words.ts';
import type { Watch } from '../../shared/watches.ts';
import { attempt, showSession, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { clock, timeLeft } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { useNow } from '../lib/useNow.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { Select } from '../ui/Select.tsx';
import { HoverMenu } from '../views/HoverMenu.tsx';
import { t } from '../../texts/index.ts';

const span = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : timeLeft(ms));

function stateText(watch: Watch, pulls: GitHubPull[]): string {
    const { kind, state, startedAt, endedAt, dueAt, lastWords, target } = watch;
    if (state !== 'running') return state === 'cancelled' || kind === 'wakeup' ? watchResult(watch) : t.watches.resultAfter(watchResult(watch), span((endedAt ?? startedAt) - startedAt));
    if (kind === 'wakeup') return t.watches.wakesUpAt(clock(dueAt ?? 0));
    if (kind === 'monitor') return lastWords || t.watches.noReportYet;
    const count = kind === 'pull' ? pulls.find((pull) => pull.repo === target?.repo && String(pull.number) === target.id)?.checkCount : undefined;
    if (count && count.all > 0) return t.watches.checksGreen(count.green, count.all);
    return kind === 'deploy' ? t.watches.deploying : t.watches.running;
}

/** Which session gets a message at the end, those of the same project first. */
function NextSession({ watch }: { watch: Watch }) {
    const { terminals, sessions, projects } = useStore((state) => state.data);
    const paths = projects.filter((project) => project.github === watch.target?.repo).map((project) => project.path);
    const options = terminals
        .filter((terminal) => terminal.kind === 'claude')
        .map(({ id, title, project, sessionId }) => {
            const session = sessions.find((entry) => entry.id === sessionId);
            return { value: id, label: session?.title ?? title, fits: [project, ...(session?.repos ?? [])].some((path) => path !== undefined && paths.includes(path)) };
        })
        .sort((a, b) => Number(b.fits) - Number(a.fits));
    return (
        <label className="watch-next">
            {t.watches.carriesOnAfterwards}
            <Select value={watch.nextTerminalId ?? ''} empty={t.watches.nobody} options={options} onChange={(id) => void attempt(() => api.request('setWatchNext', watch.id, id))} />
        </label>
    );
}

function WatchRow({ watch, now, onLeave }: { watch: Watch; now: number; onLeave: () => void }) {
    const { sessions, terminals, github } = useStore((state) => state.data);
    const [output, setOutput] = useState<string>();
    const isRunning = watch.state === 'running';
    const sessionId = watch.sessionId ?? terminals.find((terminal) => terminal.id === watch.nextTerminalId)?.sessionId;
    const session = sessions.find((entry) => entry.id === sessionId);
    const time = isRunning ? t.watches.since(span(now - watch.startedAt)) : t.watches.ago(span(now - (watch.endedAt ?? now)));
    const pull = watch.kind === 'pull' ? watch.url : undefined;
    const go = () => {
        if (!session) return;
        onLeave();
        showSession(session.id);
    };
    const view = async () => {
        if (watch.hasOutput) return setOutput(output === undefined ? ((await attempt(() => api.request('watchOutput', watch.id))) ?? '') : undefined);
        onLeave();
        if (pull && github.pulls.some(({ url }) => url === pull)) showView({ kind: 'task', id: pull });
        else if (watch.url) openUrl(watch.url);
    };
    const end = () => void attempt(() => api.request('endWatch', watch.id));
    const canView = watch.target ? true : !isRunning && watch.hasOutput === true;
    return (
        <li data-state={watch.state}>
            <i className="dot" />
            <Button className="watch-text" disabled={!session} onClick={go}>
                <b>{watchTitle(watch)}</b>
                <span>{stateText(watch, github.pulls)}</span>
                <small>
                    {watch.target ? t.watches.createdByYou : session?.title}, {time}
                </small>
            </Button>
            <div className="watch-actions">
                {session && <IconButton icon="forward" label={t.watches.toTheSession} onClick={go} />}
                {canView && <IconButton icon="expand" label={t.watches.view} aria-expanded={watch.hasOutput ? output !== undefined : undefined} onClick={() => void view()} />}
                {isRunning && (watch.target ? <IconButton icon="stop" label={t.watches.end} onClick={end} /> : <ConfirmButton icon="stop" label={t.watches.end} isIconOnly onConfirm={end} />)}
            </div>
            {watch.target && isRunning && <NextSession watch={watch} />}
            {output !== undefined && <pre className="scroll">{output || t.watches.noOutput}</pre>}
        </li>
    );
}

/** In the top bar as long as something is being waited for; what is finished stays for a few minutes. */
export function WatchMenu() {
    const watches = useStore((state) => state.data.watches);
    const now = useNow(5000);
    const [round, setRound] = useState(0);
    if (watches.length === 0) return null;
    const running = watches.filter((watch) => watch.state === 'running');
    const ended = watches.filter((watch) => watch.state !== 'running').sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
    const leave = () => setRound(round + 1);
    const list = (entries: Watch[]) => entries.map((watch) => <WatchRow key={watch.id} watch={watch} now={now} onLeave={leave} />);
    return (
        <div className="bar-set">
            <HoverMenu
                key={round}
                className="watch-menu"
                name={`${t.watches.title}: ${t.watches.counts(running.length, ended.length)}`}
                label={
                    <>
                        <Icon name="preview" />
                        {running.length > 0 && <b className="bar-count">{running.length}</b>}
                        {running.length > 0 ? t.watches.watched : t.watches.justFinished}
                    </>
                }
            >
                <header className="bar-drop-head">
                    <h2 title={t.watches.whatIsBeingWaitedFor}>{t.watches.title}</h2>
                    <small>{t.watches.counts(running.length, ended.length)}</small>
                </header>
                <div className="bar-drop-body scroll">
                    {running.length > 0 && <ul>{list(running)}</ul>}
                    {ended.length > 0 && (
                        <>
                            <h3>{t.watches.finishedHeading}</h3>
                            <ul>{list(ended)}</ul>
                        </>
                    )}
                </div>
            </HoverMenu>
        </div>
    );
}
