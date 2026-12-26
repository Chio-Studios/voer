import { dayOf, type ClosedIssue, type DayReview } from '../../shared/day.ts';
import type { DayProject } from '../../shared/types.ts';
import { readClosedIssues } from '../github/issues.ts';
import { midnight } from '../projects/today.ts';
import { dayPath, readDayFile } from './day-files.ts';
import { t } from '../../texts/index.ts';

interface DayReviewSources {
    folder: string;
    /** The person's own repos on GitHub. */
    own: string[];
    projects: () => Promise<DayProject[]>;
    closed?: (own: string[], since: number) => Promise<ClosedIssue[]>;
}

/** The written review and what the app knows itself. If one part is missing, the others are still there. */
export async function readDayReview({ folder, own, projects, closed = readClosedIssues }: DayReviewSources, now = Date.now()): Promise<DayReview> {
    const date = dayOf(now);
    const errors: string[] = [];
    const orElse = async <T>(work: () => T | Promise<T>, fallback: T, say: (error: unknown) => string): Promise<T> => {
        try {
            return await work();
        } catch (error) {
            errors.push(say(error));
            return fallback;
        }
    };
    const [text, days, issues] = await Promise.all([
        orElse(() => readDayFile(folder, date), '', (error) => (error instanceof Error ? error.message : String(error))),
        orElse(projects, [], () => t.app.todaysCommitsCould),
        orElse(() => (own.length > 0 ? closed(own, midnight(now)) : []), [], () => t.app.githubIsNotRespondingSo),
    ]);
    return { date, path: folder ? dayPath(folder, date) : '', text, projects: days, closed: issues, errors };
}
