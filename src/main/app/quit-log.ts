import { appendFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

let path = '';

/** The steps of the last quit, for the case that the app does not end. Only these fixed words, nothing about sessions. */
export function openQuitLog(data: string): void {
    path = join(data, 'quit.log');
    rmSync(path, { force: true });
}

export function noteQuit(step: string): void {
    if (!path) return;
    try {
        appendFileSync(path, `${new Date().toISOString()} ${step}\n`);
    } catch {
        // Quitting is more important than writing about it.
    }
}
