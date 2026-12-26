import { compareVersions, TESTED, versionFit } from '../../shared/claude-version.ts';
import type { Problem } from '../../shared/problems.ts';
import { t } from '../../texts/index.ts';
import type { LiveSession } from './live-sessions.ts';

/** The latest version currently running, empty if none is. Windows opened before an update keep the old one. */
export const runningVersion = (live: LiveSession[]): string => live.map((entry) => entry.version).filter(Boolean).sort(compareVersions).at(-1) ?? '';

/** What about the running Claude Code does not fit this app, so that nobody relies on wrong values. */
export function claudeProblems(version: string, unreadable: string[]): Omit<Problem, 'since'>[] {
    const fit = version ? versionFit(version) : 'ok';
    const found: Omit<Problem, 'since'>[] = [];
    if (fit === 'old') found.push({ id: 'claude-old', title: t.app.claudeIsOld, text: t.app.claudeIsOldNote(TESTED.oldest, version), detail: version, fix: { kind: 'command', label: t.app.updateClaude, command: 'claude update' } });
    if (fit === 'unknown') found.push({ id: 'claude-unknown', title: t.app.claudeIsUnknown, text: t.app.claudeIsUnknownNote(TESTED.newest, version), detail: version });
    if (unreadable.length > 0) found.push({ id: 'claude-format', title: t.app.claudeFormat, text: t.app.claudeFormatNote, detail: [version, ...unreadable].filter(Boolean).join('\n') });
    return found;
}
