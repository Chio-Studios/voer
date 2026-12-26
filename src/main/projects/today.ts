import type { DayProject, Project, SessionSummary } from '../../shared/types.ts';
import { mapLimited, run } from '../lib/run.ts';

export function midnight(now: number): number {
    const day = new Date(now);
    return day.setHours(0, 0, 0, 0);
}

/** What happened in which project today: sessions and commits. */
export async function readToday(projects: Project[], sessions: SessionSummary[], workspace: string, now = Date.now()): Promise<DayProject[]> {
    const since = midnight(now);
    const today = sessions.filter((session) => !session.lead && session.updatedAt >= since && session.messageCount > 0);
    const rows = await mapLimited(projects, 6, async (project): Promise<DayProject> => {
        const log = project.lastCommitAt >= since ? await run('git', ['log', `--since=${new Date(since).toISOString()}`, '--no-merges', '--format=%s'], { cwd: project.path }) : '';
        const own = today.filter((session) => (session.repos.find((repo) => repo !== workspace) ?? session.repos[0]) === project.path);
        return { path: project.path, name: project.name, commits: log.split('\n').filter(Boolean), sessions: own.map(({ id, title }) => ({ id, title })) };
    });
    return rows.filter((row) => row.commits.length + row.sessions.length > 0).sort((a, b) => b.commits.length + b.sessions.length - a.commits.length - a.sessions.length);
}
