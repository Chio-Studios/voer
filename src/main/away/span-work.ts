import { statSync } from 'node:fs';
import { join } from 'node:path';
import type { AwaySpan, SpanWork } from '../../shared/away.ts';
import type { SessionSummary } from '../../shared/types.ts';
import { isTouched, type SessionWork } from '../claude/session-work.ts';
import { mapLimited, run } from '../lib/run.ts';
import { diffOverview } from '../projects/git.ts';

/** Git rounds to seconds. */
const TOLERANCE = 1000;

interface SpanWorkInput extends AwaySpan {
    sessionId: string;
    repos: string[];
    work: SessionWork;
}

/** Commits made while a command of this session was running, and files it changed during that time. */
export async function readSpanWork({ sessionId, repos, work, from, to }: SpanWorkInput): Promise<SpanWork> {
    const files = new Set<string>();
    let commits = 0;
    for (const repo of repos) {
        const log = await run('git', ['log', `--since=${new Date(from - TOLERANCE).toISOString()}`, `--until=${new Date(to + TOLERANCE).toISOString()}`, '--no-merges', '--format=%x00%ct', '--name-only'], { cwd: repo }).catch(() => '');
        for (const entry of log.split('\0').slice(1)) {
            const [time = '0', ...names] = entry.split('\n').filter(Boolean);
            const at = Number(time) * 1000;
            if (!work.commandTimes.some(([start, end]) => at >= start - TOLERANCE && at <= end + TOLERANCE)) continue;
            commits++;
            for (const name of names) files.add(join(repo, name));
        }
        const { files: open } = await diffOverview(repo, 'working').catch(() => ({ files: [] }));
        for (const { path } of open) {
            const changedAt = statSync(join(repo, path), { throwIfNoEntry: false })?.mtimeMs;
            if (changedAt !== undefined && changedAt >= from && changedAt <= to + TOLERANCE && isTouched(work, repo, path)) files.add(join(repo, path));
        }
    }
    return { sessionId, files: files.size, commits };
}

export function readSpanWorks(sessions: SessionSummary[], { from, to }: AwaySpan, workOf: (sessionId: string) => Promise<SessionWork | null>): Promise<SpanWork[]> {
    return mapLimited(sessions, 3, async ({ id, repos }) => {
        const work = await workOf(id);
        return work ? readSpanWork({ sessionId: id, repos, work, from, to }) : { sessionId: id, files: 0, commits: 0 };
    });
}
