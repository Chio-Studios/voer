import { useMemo } from 'react';
import { showSession } from '../lib/actions.ts';
import { timeLeft } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Columns } from '../lib/charts.tsx';
import { usageDays, usageShares } from '../lib/usage.ts';
import { byName, useSort } from './sorting.ts';
import { Quiet, SortBar, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const SHOWN = 8;
const sorts = (): ['share' | 'name', string][] => [
    ['share', t.widgets.byShare],
    ['name', t.widgets.byName],
];

function Bar({ label, note, share, onClick }: { label: string; note: string; share: number; onClick?: () => void }) {
    return (
        <li>
            <Button className="usage-row" title={label} disabled={!onClick} onClick={onClick}>
                <span>{label}</span>
                <small>{note}</small>
                <i className="track" data-level={share >= 85 ? 'tight' : share >= 60 ? 'high' : undefined}>
                    <i style={{ transform: `scaleX(${Math.min(100, share) / 100})` }} />
                </i>
            </Button>
        </li>
    );
}

export function Usage() {
    const { statuses, sessions } = useStore((state) => state.data);
    const newest = useMemo(() => [...statuses].filter((status) => status.week || status.fiveHours).sort((a, b) => b.updatedAt - a.updatedAt)[0], [statuses]);
    const [sort, setSort] = useSort('usage', sorts());
    const shares = useMemo(() => {
        const most = usageShares(sessions).slice(0, SHOWN);
        return sort === 'name' ? most.sort(byName(({ session }) => session.title)) : most;
    }, [sessions, sort]);
    const days = useMemo(() => usageDays(sessions), [sessions]);
    const limits = [
        [t.widgets.fiveHours, newest?.fiveHours],
        [t.widgets.week, newest?.week],
    ] as const;
    return (
        <Widget title={t.widgets.usage} {...(newest?.fiveHours ? { fact: `${Math.round(newest.fiveHours.used)} %` } : {})} tools={<em>{t.widgets.last7Days}</em>}>
            {!newest && <Quiet>{t.widgets.theLimitsAppearAsSoon}</Quiet>}
            <ul>
                {limits.map(([label, limit]) => limit && <Bar key={label} label={label} note={t.widgets.resetsIn(Math.round(limit.used), timeLeft(limit.resetsAt - Date.now()))} share={limit.used} />)}
            </ul>
            {days.some(({ share }) => share > 0) && (
                <Columns values={days} color="var(--mix-1)">
                    <span>{days[0]?.short}</span>
                    <span>{t.widgets.usagePerDayEstimated}</span>
                    <span>{t.widgets.today}</span>
                </Columns>
            )}
            <p className="caption">{t.widgets.sharePerSessionEstimated}</p>
            {shares.length > 1 && <SortBar value={sort} options={sorts()} onChange={setSort} />}
            <ul>
                {shares.map(({ session, share }) => (
                    <Bar key={session.id} label={session.title} note={share < 1 ? t.widgets.under1Percent : `${Math.round(share)} %`} share={share} onClick={() => showSession(session.id)} />
                ))}
            </ul>
        </Widget>
    );
}
