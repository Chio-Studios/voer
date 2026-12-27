import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { readJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';

const RECENT = 2 * 86_400_000;

export interface SubagentFile {
    path: string;
    size: number;
    mtimeMs: number;
    /** Session that started it. */
    lead: string;
    name: string;
    /** What it is about, in a few words; empty if the name already says so. */
    task: string;
    finished: boolean;
}

export const isSubagent = (path: string) => /[\\/]subagents[\\/]/.test(path);

/** Named helpers of a session and those running in the background. Short lookup helpers are left out. */
export function subagentsOf(projectFolder: string, sessionId: string, now = Date.now()): SubagentFile[] {
    const folder = join(projectFolder, sessionId, 'subagents');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).flatMap((file): SubagentFile[] => {
        if (!file.endsWith('.jsonl')) return [];
        const path = join(folder, file);
        const { size, mtimeMs } = statSync(path);
        if (now - mtimeMs > RECENT) return [];
        const meta = readJson(join(folder, `${basename(file, '.jsonl')}.meta.json`));
        if (!isFields(meta) || !(meta.name || meta.requestShape === 'background')) return [];
        return [{ path, size, mtimeMs, lead: sessionId, name: String(meta.name || meta.description || ''), task: String((meta.name && meta.description) || ''), finished: meta.finished === true }];
    });
}
