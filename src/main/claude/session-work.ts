import { statSync } from 'node:fs';
import { basename, join } from 'node:path';

/** What a session has touched, as far as its transcript reveals it. */
export interface SessionWork {
    startedAt: number;
    /** Files from the writing tools, full paths. */
    edited: string[];
    /** From when to when commands were running. */
    commandTimes: [from: number, to: number][];
    /** Commands that may have deleted or moved something. */
    removals: string[];
}

/** Clock and file system round differently. */
const TOLERANCE = 1000;

/**
 * Does a changed file belong to this session? Writing tools name the path. Commands don't,
 * there it counts whether the file was last changed while one was running.
 */
export function isTouched(work: SessionWork, repo: string, path: string): boolean {
    const full = join(repo, path);
    if (work.edited.includes(full)) return true;
    const changedAt = statSync(full, { throwIfNoEntry: false })?.mtimeMs;
    if (changedAt === undefined) return work.removals.some((command) => command.includes(basename(path)));
    return work.commandTimes.some(([from, to]) => changedAt >= from - TOLERANCE && changedAt <= to + TOLERANCE);
}
