import { dateFormat } from '../../shared/words.ts';
import type { SessionSummary } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';

const DAY = 86_400_000;

export interface UsageShare {
    session: SessionSummary;
    /** Percent of the usage of the last seven days. */
    share: number;
}

export function usageShares(sessions: SessionSummary[], now = Date.now()): UsageShare[] {
    const days = new Set(Array.from({ length: 7 }, (_, index) => new Date(now - index * DAY).toLocaleDateString('sv')));
    const used = sessions.map((session) => ({ session, weight: Object.entries(session.usage).reduce((sum, [day, weight]) => sum + (days.has(day) ? weight : 0), 0) }));
    const total = used.reduce((sum, { weight }) => sum + weight, 0);
    if (total === 0) return [];
    return used.filter(({ weight }) => weight > 0).sort((a, b) => b.weight - a.weight).map(({ session, weight }) => ({ session, share: (weight / total) * 100 }));
}

const DAY_NAME = dateFormat({ weekday: 'short', day: '2-digit', month: '2-digit' });
const SHORT = dateFormat({ weekday: 'short' });

/** The last seven days, the strongest fills the whole height. */
export function usageDays(sessions: SessionSummary[], now = Date.now()): { key: string; short: string; title: string; share: number }[] {
    const days = Array.from({ length: 7 }, (_, index) => now - (6 - index) * DAY).map((at) => {
        const key = new Date(at).toLocaleDateString('sv');
        return { key, at, amount: sessions.reduce((sum, session) => sum + (session.usage[key] ?? 0), 0) };
    });
    const total = days.reduce((sum, { amount }) => sum + amount, 0);
    const most = Math.max(...days.map(({ amount }) => amount), 1);
    return days.map(({ key, at, amount }) => ({ key, short: SHORT.format(at), title: t.lib.ofTheWeek(DAY_NAME.format(at), total > 0 ? Math.round((amount / total) * 100) : 0), share: amount / most }));
}
