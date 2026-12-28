import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SessionDetail, Step, StepDetail } from '../../shared/types.ts';
import { attempt, showSession } from '../lib/actions.ts';
import { useWorkSource } from '../lib/work-source.ts';
import { clock, count, duration } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import type { TeamOf } from '../lib/team.ts';
import { TeamList } from './TeamList.tsx';
import { Empty, Panel } from './Panel.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const SHOWN = 300;

function StepContent({ sessionId, step }: { sessionId: string; step: Step }) {
    const [detail, setDetail] = useState<StepDetail>();
    const source = useWorkSource();
    useEffect(() => {
        void attempt(() => source.step(sessionId, step.id)).then(setDetail);
    }, [source, sessionId, step.id, step.state]);
    if (!detail) return null;
    return (
        <div className="step-detail">
            <pre>{detail.input}</pre>
            {detail.output && <pre>{detail.output}</pre>}
        </div>
    );
}

function StepRow({ sessionId, step, hasContent }: { sessionId: string; step: Step; hasContent: boolean }) {
    const [isOpen, setOpen] = useState(false);
    return (
        <li className={`step ${step.state}`}>
            <Button aria-expanded={hasContent ? isOpen : undefined} disabled={!hasContent} onClick={() => setOpen(!isOpen)}>
                <time>{clock(step.at)}</time>
                <span>
                    <b>{step.tool}</b>
                    <small>{duration(step.durationMs ?? 0)}</small>
                    <span className="step-label">{step.label}</span>
                </span>
            </Button>
            {isOpen && <StepContent sessionId={sessionId} step={step} />}
        </li>
    );
}

/** What Claude is doing right now: every tool with duration and result. Read along from another device, only the names come, not what is in them. */
export function StepsPanel({ detail, previous, team, isRemote = false }: { detail: SessionDetail | null; previous?: string | undefined; team?: TeamOf | undefined; isRemote?: boolean }) {
    const before = useStore((state) => state.data.sessions.find((session) => session.id === previous));
    const list = useRef<HTMLOListElement>(null);
    const isPinned = useRef(true);
    const steps = detail?.steps ?? [];
    useLayoutEffect(() => {
        if (isPinned.current && list.current) list.current.scrollTop = list.current.scrollHeight;
    }, [detail]);
    const onScroll = () => {
        const element = list.current;
        if (element) isPinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
    };
    return (
        <Panel title={t.panels.steps} {...(isRemote ? {} : { kind: 'steps' as const })} fact={count(steps.length, t.panels.tool, t.panels.tools)}>
            {before && (
                <Button className="previous" title={t.panels.theTranscriptBeforeClear} onClick={() => showSession(before.id)}>
                    {t.panels.before} <b>{before.title}</b>
                </Button>
            )}
            {team && (
                <section className="steps-team scroll" aria-label={t.panels.team}>
                    <h3>{t.panels.team}</h3>
                    <TeamList team={team} />
                </section>
            )}
            {steps.length === 0 && <Empty>{t.panels.noToolUsedYet}</Empty>}
            <ol ref={list} className="steps scroll" onScroll={onScroll}>
                {steps.slice(-SHOWN).map((step) => (
                    <StepRow key={step.id} sessionId={detail?.id ?? ''} step={step} hasContent={!isRemote} />
                ))}
            </ol>
        </Panel>
    );
}
