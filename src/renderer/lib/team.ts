import type { ClaudeStatus, Limit, SessionSummary } from '../../shared/types.ts';
import { byAlphabet } from '../../shared/words.ts';
import { timeLeft } from './format.ts';
import { t } from '../../texts/index.ts';

/** How long a worker may stay silent, even a long build usually stays below it. */
const SILENT = 10 * 60_000;
const RANK: Record<SessionSummary['state'], number> = { asks: 0, busy: 1, done: 2, ready: 2, paused: 2, ended: 3 };

export interface TeamOf {
    lead: SessionSummary;
    workers: SessionSummary[];
}

export const isStuck = (session: SessionSummary, now: number) => session.lead !== undefined && session.state === 'busy' && now - session.updatedAt > SILENT;

export const workersOf = (sessions: SessionSummary[], leadId: string | undefined) =>
    leadId ? sessions.filter((session) => session.lead === leadId).sort((a, b) => RANK[a.state] - RANK[b.state] || byAlphabet(a.title, b.title)) : [];

/** All sessions with workers, first those still being worked in. */
export function teams(sessions: SessionSummary[]): TeamOf[] {
    const working = ({ workers }: TeamOf) => workers.filter((worker) => worker.state === 'busy').length;
    return sessions
        .flatMap((lead) => {
            const workers = lead.lead ? [] : workersOf(sessions, lead.id);
            return workers.length > 0 ? [{ lead, workers }] : [];
        })
        .sort((a, b) => working(b) - working(a));
}

export function workerText(worker: SessionSummary, now: number): string {
    if (isStuck(worker, now)) return t.lib.silentFor(timeLeft(now - worker.updatedAt));
    if (worker.state === 'busy') return t.lib.working2;
    return worker.state === 'ended' ? t.lib.finished : t.lib.waitingForATask;
}

/** From the first task to the last line; whoever is working keeps counting. */
export const workedFor = ({ state, startedAt, updatedAt }: SessionSummary, now: number) => Math.max(0, (state === 'busy' ? now : updatedAt) - startedAt);

const spent = ({ usage }: SessionSummary) => Object.values(usage).reduce((sum, weight) => sum + weight, 0);

/** Share in percent of the usage of lead and workers together. */
export function usageInTeam(worker: SessionSummary, { lead, workers }: TeamOf): number {
    const total = [lead, ...workers].reduce((sum, session) => sum + spent(session), 0);
    return total > 0 ? Math.round((spent(worker) / total) * 100) : 0;
}

/** Short for the lead's card: how many are working, silent or finished. */
export function teamChips(workers: SessionSummary[], now: number): { name: string; color: string }[] {
    const stuck = workers.filter((worker) => isStuck(worker, now)).length;
    const busy = workers.filter((worker) => worker.state === 'busy').length - stuck;
    const finished = workers.filter((worker) => worker.state === 'ended').length;
    const waiting = workers.length - stuck - busy - finished;
    return [
        ...(stuck > 0 ? [{ name: t.lib.workersSilent(stuck), color: 'var(--alert)' }] : []),
        ...(waiting > 0 ? [{ name: t.lib.workersWaiting(waiting), color: 'var(--project-orange)' }] : []),
        ...(busy > 0 ? [{ name: t.lib.workersBusy(busy), color: 'var(--accent)' }] : []),
        ...(finished > 0 ? [{ name: t.lib.workersFinished(finished), color: 'var(--green)' }] : []),
    ];
}

export function fiveHourLimit(statuses: ClaudeStatus[], now: number): Limit | undefined {
    return statuses.filter((status) => status.fiveHours && status.fiveHours.resetsAt > now).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.fiveHours;
}
