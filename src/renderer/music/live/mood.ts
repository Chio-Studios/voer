import type { SessionState, SessionSummary } from '../../../shared/types.ts';
import type { Energy, Motif } from './score.ts';
import { t } from '../../../texts/index.ts';

/** How long an input keeps having an effect. */
const WARM = 12_000;

type Watched = Pick<SessionSummary, 'id' | 'state' | 'lead'>;

export const busyIn = (sessions: Watched[]) => sessions.filter((session) => session.state === 'busy').length;

/** One or two working sessions set the beat, the person's own input adds a level. */
export function energyOf(busy: number, sinceInput: number): Energy {
    const base = busy === 0 ? 0 : busy < 3 ? busy : 3;
    return Math.min(3, base + (sinceInput < WARM ? 1 : 0)) as Energy;
}

export function moodText(busy: number, energy: Energy): string {
    if (busy > 0) return busy === 1 ? t.overview.n1SessionIsWorking : t.overview.sessionsAreWorking(busy);
    return energy > 0 ? t.overview.playsAlongWithYou : t.overview.calmNothingIsGoing;
}

/** What has finished or is asking since the last time. Workers don't count, their lead reports them. */
export function motifsBetween(before: Map<string, SessionState>, sessions: Watched[]): Motif[] {
    return sessions.flatMap(({ id, state, lead }): Motif[] => {
        const last = before.get(id);
        if (lead || last === undefined || last === state) return [];
        if (state === 'asks') return ['asks'];
        return last === 'busy' && state !== 'ended' ? ['done'] : [];
    });
}
