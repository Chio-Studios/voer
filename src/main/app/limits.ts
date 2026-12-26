import type { ClaudeStatus, Limit, SessionSummary } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';
import { dateFormat } from '../../shared/words.ts';

const STEPS = [95, 80];
/** From this many workers at once and this much usage on it gets tight before the 80 percent are reached. */
const MANY_WORKERS = 3;
const TIGHT = 60;
const SAME_WINDOW = 10 * 60_000;
const TIME = dateFormat({ hour: '2-digit', minute: '2-digit' });

export interface LimitWarning {
    title: string;
    text: string;
}

function currentLimit(statuses: ClaudeStatus[], now: number): Limit | undefined {
    return statuses.filter((status) => status.fiveHours && status.fiveHours.resetsAt > now).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.fiveHours;
}

/** Warns once at 80 and once at 95 percent of the five hours, then not again until the reset. */
export class LimitWatch {
    private warned = { resetsAt: 0, step: 0 };
    private warnedTeamAt = 0;

    check(statuses: ClaudeStatus[], sessions: SessionSummary[], now = Date.now()): LimitWarning | undefined {
        const limit = currentLimit(statuses, now);
        const step = STEPS.find((entry) => (limit?.used ?? 0) >= entry);
        if (!limit || !step) return undefined;
        const isSameWindow = Math.abs(limit.resetsAt - this.warned.resetsAt) < SAME_WINDOW;
        if (isSameWindow && step <= this.warned.step) return undefined;
        this.warned = { resetsAt: limit.resetsAt, step };
        const today = new Date(now).toLocaleDateString('sv');
        const [heaviest] = sessions.filter((session) => (session.usage[today] ?? 0) > 0).sort((a, b) => (b.usage[today] ?? 0) - (a.usage[today] ?? 0));
        return { title: t.app.n5HourLimitAt(Math.round(limit.used)), text: t.app.freeAgainAt(TIME.format(limit.resetsAt), heaviest ? t.app.usedTheMostToday(heaviest.title) : '') };
    }

    /** Once per five hours, when many workers are working at the same time. */
    checkTeam(statuses: ClaudeStatus[], sessions: SessionSummary[], now = Date.now()): LimitWarning | undefined {
        const limit = currentLimit(statuses, now);
        const working = sessions.filter((session) => session.lead && session.state === 'busy').length;
        if (!limit || limit.used < TIGHT || working < MANY_WORKERS || Math.abs(limit.resetsAt - this.warnedTeamAt) < SAME_WINDOW) return undefined;
        this.warnedTeamAt = limit.resetsAt;
        return { title: t.app.workersAreWorking(working), text: t.app.the5HourLimit(Math.round(limit.used), TIME.format(limit.resetsAt)) };
    }
}
