import { useState } from 'react';
import { RELAY_AT, stillRunning, type Relay } from '../../shared/relay.ts';
import type { OpenTerminal } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { Markdown } from '../lib/markdown.tsx';
import { notice, useStore } from '../lib/store.ts';
import { openUrl } from '../lib/tasks.ts';
import { focusTerminal, inputText } from '../lib/terminal-registry.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { t } from '../../texts/index.ts';

/** The text would otherwise stand before the task and be sent along. */
function isInputFree(terminalId: string): boolean {
    if (inputText(terminalId) === '') return true;
    notice(t.project.thereIsStillText);
    focusTerminal(terminalId);
    return false;
}

const stageNames = (): [Relay['stage'], string][] => [
    ['writing', t.project.saveProgress],
    ['review', t.project.reviewPrompt],
    ['clearing', t.project.carryOnFresh2],
];

const follow = (target: string) => {
    if (/^https?:/.test(target)) openUrl(target);
};
const cancel = (terminalId: string) => void attempt(() => api.request('cancelRelay', terminalId));
const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => notice(t.project.promptCopied));

export function RelayButton({ terminal }: { terminal: OpenTerminal | undefined }) {
    const isActive = useStore((state) => state.data.relays.some((relay) => relay.terminalId === terminal?.id));
    const used = useStore((state) => state.data.statuses.find((status) => status.sessionId === terminal?.sessionId)?.contextUsed ?? 0);
    if (!terminal?.running || terminal.kind !== 'claude' || isActive) return null;
    const start = () => {
        if (isInputFree(terminal.id)) void attempt(() => api.request('startRelay', terminal.id)).then(() => focusTerminal(terminal.id));
    };
    return (
        <Button icon="swap" className={used >= RELAY_AT ? 'lit' : undefined} title={t.project.claudeSavesItsProgress} onClick={start}>
            {t.project.handoff}
        </Button>
    );
}

function Review({ relay, sessionId }: { relay: Relay; sessionId: string | undefined }) {
    const [text, setText] = useState(relay.prompt);
    const [isEditing, setEditing] = useState(false);
    const [isBusy, setBusy] = useState(false);
    const running = useStore((state) => stillRunning(sessionId, state.data.sessions, state.data.shells));
    const go = async () => {
        if (!isInputFree(relay.terminalId)) return;
        setBusy(true);
        await attempt(() => api.request('goRelay', relay.terminalId, text, running !== ''));
        setBusy(false);
        focusTerminal(relay.terminalId);
    };
    return (
        <>
            {isEditing ? (
                <textarea autoFocus className="scroll" aria-label={t.project.followUpPrompt} rows={10} value={text} onChange={(event) => setText(event.target.value)} />
            ) : (
                <div className="relay-prompt scroll" tabIndex={0} aria-label={t.project.followUpPrompt}>
                    <Markdown source={text} onLink={follow} />
                </div>
            )}
            {running && <p className="relay-warning">{t.project.somethingIsStillRunning} {running}{t.project.afterClearingTheNewSession}</p>}
            {relay.note && <p className="relay-warning">{relay.note}</p>}
            <footer>
                <Button icon={isEditing ? 'check' : 'edit'} aria-pressed={isEditing} onClick={() => setEditing(!isEditing)}>
                    {isEditing ? t.project.done : t.project.edit}
                </Button>
                <Button icon="copy" onClick={() => copy(text)}>
                    {t.project.copy}
                </Button>
                <span className="gap" />
                <Button onClick={() => cancel(relay.terminalId)}>{t.project.cancel}</Button>
                <Button icon="play" variant="primary" disabled={isBusy || !text.trim()} title={t.project.clearsTheContextAndSends} onClick={() => void go()}>
                    {running ? t.project.carryOnAnyway : t.project.carryOnFresh}
                </Button>
            </footer>
        </>
    );
}

function Progress({ relay }: { relay: Relay }) {
    const isClearing = relay.stage === 'clearing';
    return (
        <div className="relay-line">
            <i className={`dot ${relay.note ? 'asks' : 'busy'}`} />
            <span>{isClearing ? t.project.theContextIsBeingCleared : relay.note || t.project.claudeIsSavingItsProgress}</span>
            {!isClearing && <Button onClick={() => cancel(relay.terminalId)}>{t.project.cancel}</Button>}
        </div>
    );
}

function Failed({ relay }: { relay: Relay }) {
    return (
        <div className="relay-line">
            <i className="dot asks" />
            <span>{relay.note}</span>
            {relay.prompt && (
                <Button icon="copy" onClick={() => copy(relay.prompt)}>
                    {t.project.copyPrompt}
                </Button>
            )}
            <Button onClick={() => cancel(relay.terminalId)}>{t.project.close}</Button>
        </div>
    );
}

/** Where the handoff currently stands. */
function Steps({ stage }: { stage: Relay['stage'] }) {
    const at = stageNames().findIndex(([key]) => key === stage);
    return (
        <ol className="relay-steps">
            {stageNames().map(([key, label], index) => (
                <li key={key} data-done={index < at || undefined} aria-current={index === at ? 'step' : undefined}>
                    <i>{index < at ? <Icon name="check" /> : index + 1}</i>
                    {label}
                </li>
            ))}
        </ol>
    );
}

/** Stands above the bar at the Claude window as long as a handoff is running. */
export function RelayBar({ terminal }: { terminal: OpenTerminal | undefined }) {
    const relay = useStore((state) => state.data.relays.find((entry) => entry.terminalId === terminal?.id));
    if (!relay) return null;
    return (
        <section className="relay" data-stage={relay.stage} aria-label={t.project.handoff} aria-live="polite">
            <div className="relay-card">
                <header>
                    <h3>{t.project.handoff}</h3>
                    {relay.stage !== 'failed' && <Steps stage={relay.stage} />}
                </header>
                {relay.stage === 'review' ? <Review relay={relay} sessionId={terminal?.sessionId} /> : relay.stage === 'failed' ? <Failed relay={relay} /> : <Progress relay={relay} />}
            </div>
        </section>
    );
}
