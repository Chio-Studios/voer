import { rmSync, statSync } from 'node:fs';
import type { OpenTerminal } from '../../shared/types.ts';
import { isFields } from '../lib/fields.ts';
import { readJson } from '../lib/json-file.ts';

/** `app/swap.ts` writes it shortly before starting the new version. */
export const RESUME_FILE = 'resume.json';
const VALID_FOR = 10 * 60_000;
const LOOK_EVERY = 500;
const LONGEST_START = 15_000;
const MOST_BYTES = 100_000;

/** Which windows were running before the switch. The file is valid once, then it is gone. */
export function takeResumeList(path: string, now = Date.now()): string[] {
    const size = statSync(path, { throwIfNoEntry: false })?.size;
    if (size === undefined) return [];
    const saved = size <= MOST_BYTES ? readJson(path) : undefined;
    rmSync(path, { force: true });
    if (!isFields(saved) || typeof saved.at !== 'number' || !Array.isArray(saved.terminals)) return [];
    const age = now - saved.at;
    if (age < 0 || age > VALID_FOR) return [];
    return [...new Set(saved.terminals.filter((id) => typeof id === 'string'))];
}

interface ResumeSteps {
    terminals: () => OpenTerminal[];
    start: (terminalId: string) => void;
    /** Has Claude Code reported in this window? */
    isReady: (terminalId: string) => boolean;
    isStopped: () => boolean;
    sleep?: (ms: number) => Promise<void>;
}

/** Starts one window after the other, the next only once the previous one is up. */
export async function resumeInTurn(ids: string[], { terminals, start, isReady, isStopped, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: ResumeSteps): Promise<void> {
    for (const id of ids) {
        if (isStopped()) return;
        const terminal = terminals().find((entry) => entry.id === id);
        if (!terminal || terminal.running) continue;
        start(id);
        if (terminal.kind !== 'claude') continue;
        for (let waited = 0; waited < LONGEST_START && !isReady(id) && !isStopped(); waited += LOOK_EVERY) await sleep(LOOK_EVERY);
    }
}
