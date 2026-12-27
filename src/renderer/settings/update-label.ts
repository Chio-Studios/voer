import type { UpdateState } from '../../shared/desk.ts';
import { count } from '../lib/format.ts';
import { t } from '../../texts/index.ts';

/** What the top bar says about a new version, from GitHub or from the source folder. Empty if there is nothing to know. */
export function updateLabel({ role, phase, release, last, progress, commits, source }: UpdateState): string {
    if (last) return last.isDone ? t.settings.whatIsNew : t.settings.updateFailed;
    if (phase === 'waiting') return t.settings.waitsForSessions;
    if (phase === 'downloading') return t.settings.percent(Math.round(progress * 100));
    if (phase === 'building') return t.settings.checksAndBuilds;
    if (phase === 'failed' && source) return t.settings.buildFailed;
    if (release || phase === 'built' || phase === 'testing') return t.settings.newVersion;
    return role === 'app' && commits.length > 0 ? count(commits.length, t.settings.newCommit, t.settings.newCommits) : '';
}
