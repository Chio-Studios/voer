import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';
import { platform } from '../platform/index.ts';

export interface LiveSession {
    pid: number;
    sessionId: string;
    status: string;
    name: string;
    cwd: string;
    version: string;
}

function isRunning(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

/** All Claude Code windows currently running on this computer. */
export function liveSessions(folder: string): LiveSession[] {
    let names: string[] = [];
    try {
        names = readdirSync(folder).filter((name) => /^\d+\.json$/.test(name));
    } catch {
        return [];
    }
    return names.flatMap((name) => {
        const entry = readJson(join(folder, name));
        if (!isFields(entry) || typeof entry.pid !== 'number' || typeof entry.sessionId !== 'string' || !isRunning(entry.pid)) return [];
        return [{ pid: entry.pid, sessionId: entry.sessionId, status: String(entry.status ?? ''), name: String(entry.name ?? ''), cwd: platform.files.native(String(entry.cwd ?? '')), version: String(entry.version ?? '') }];
    });
}

/** Running windows whose file lacks what the app relies on, probably because an update changed the format. */
export function unreadableSessions(folder: string): string[] {
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter((name) => /^\d+\.json$/.test(name) && isRunning(Number.parseInt(name, 10))).flatMap((name) => {
        const entry = readJson(join(folder, name));
        if (!isFields(entry)) return [];
        const missing = ['pid', 'sessionId'].filter((key) => entry[key] === undefined);
        return missing.length > 0 ? [`sessions/*.json: ${missing.join(', ')}`] : [];
    });
}
