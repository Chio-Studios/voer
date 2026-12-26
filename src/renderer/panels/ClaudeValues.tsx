import type { ClaudeStatus, Limit } from '../../shared/types.ts';
import { shortTimeLeft, timeLeft, tokens } from '../lib/format.ts';
import { useNow } from '../lib/useNow.ts';
import { cacheLeft, changedLines, current, level, modelNote } from './claude-values.ts';
import { Popover } from '../ui/Popover.tsx';
import { locale, t } from '../../texts/index.ts';

const TICK = 10_000;

const money = (amount: number) => amount.toLocaleString(locale(), { style: 'currency', currency: 'USD' });

function Bar({ used }: { used: number }) {
    return (
        <span className="gauge-bar">
            <i style={{ width: `${Math.min(100, used)}%` }} />
        </span>
    );
}

function Gauge({ label, used, detail }: { label: string; used: number; detail: string }) {
    return (
        <span className={`gauge ${level(used)}`}>
            {label}
            <Bar used={used} />
            <b>{Math.round(used)} %</b>
            {detail && <small>{detail}</small>}
        </span>
    );
}

function Ring({ label, limit, now }: { label: string; limit: Limit; now: number }) {
    const used = Math.round(limit.used);
    const rest = limit.resetsAt ? t.panels.left3(shortTimeLeft(limit.resetsAt - now)) : '';
    return (
        <span className={`value-ring ${level(used)}`} title={[`${label} ${used} %`, rest].filter(Boolean).join(', ')}>
            <svg viewBox="0 0 56 56" role="img" aria-label={`${label} ${used} %`}>
                <circle className="ring-track" cx="28" cy="28" r="24" />
                <circle className="ring-level" cx="28" cy="28" r="24" pathLength="100" strokeDasharray={`${Math.min(100, used)} 100`} transform="rotate(-90 28 28)" />
                <text x="28" y="33" textAnchor="middle">
                    {used}%
                </text>
            </svg>
            <span className="value-text">
                <b>{label}</b>
                {rest && <span>{rest}</span>}
            </span>
        </span>
    );
}

function Details({ status, now }: { status: ClaudeStatus; now: number }) {
    const { cache } = status;
    const [fiveHours, week] = [current(status.fiveHours, now), current(status.week, now)];
    const rest = (limit: Limit) => (limit.resetsAt ? t.panels.left2(timeLeft(limit.resetsAt - now)) : '');
    const left = cache && cacheLeft(cache, now);
    return (
        <div className="value-list">
            <span>
                <b>{status.model}</b> {status.effort}
            </span>
            <Gauge label={t.panels.context} used={status.contextUsed} detail={t.panels.of2(tokens(status.contextTokens), tokens(status.contextSize))} />
            {fiveHours && <Gauge label={t.panels.fiveHours} used={fiveHours.used} detail={rest(fiveHours)} />}
            {week && <Gauge label={t.panels.week} used={week.used} detail={rest(week)} />}
            {left && (
                <span className="value-row">
                    {t.panels.cache2} <b>{left === t.panels.expired ? left : t.panels.left(left)}</b>
                </span>
            )}
            {left && <small>{left === t.panels.expired ? t.panels.theNextAnswerReadsEverything : t.panels.forThisLongTheNext}</small>}
            <span className="value-row">
                {t.panels.cost} <b>{money(status.cost)}</b>
            </span>
            <span className="value-row">
                {t.panels.duration} <b>{timeLeft(status.durationMs)}</b>
            </span>
            {status.added + status.removed > 0 && (
                <span className="value-row">
                    {t.panels.changedLines}
                    <span>
                        <u>+{status.added}</u> <s>−{status.removed}</s>
                    </span>
                </span>
            )}
        </div>
    );
}

function Values({ status, now }: { status: ClaudeStatus; now: number }) {
    const { contextUsed, contextTokens, contextSize } = status;
    const [fiveHours, week] = [current(status.fiveHours, now), current(status.week, now)];
    const note = modelNote(status, now);
    return (
        <>
            <span className="value-side value-limits">
                {fiveHours && <Ring label={t.panels.fiveHours} limit={fiveHours} now={now} />}
                {week && <Ring label={t.panels.week} limit={week} now={now} />}
            </span>
            <span className={`value-context ${level(contextUsed)}`}>
                <span>
                    <strong>{Math.round(contextUsed)} %</strong>
                    <span>
                        <b>{t.panels.context}</b>
                        <span className="value-comma">, </span>
                        <span>
                            {tokens(contextTokens)} {t.panels.of} {tokens(contextSize)}
                        </span>
                    </span>
                </span>
                <Bar used={contextUsed} />
            </span>
            <span className="value-side value-facts">
                <span className="value-text value-model">
                    <b>{status.model}</b>
                    {note && <span>{note}</span>}
                </span>
                <span className="value-text value-cost">
                    <b>{money(status.cost)}</b>
                    <span>{[shortTimeLeft(status.durationMs), changedLines(status)].filter(Boolean).join(', ')}</span>
                </span>
            </span>
        </>
    );
}

/** The context is always in the middle, a click shows all values. */
export function ClaudeValues({ status }: { status: ClaudeStatus }) {
    const now = Math.max(useNow(TICK), status.updatedAt);
    return (
        <Popover className="values" title={t.panels.showAllValues} label={<Values status={status} now={now} />} isSmall>
            <Details status={status} now={now} />
        </Popover>
    );
}
