import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ClaudeStatus, Limit, PromptCache } from '../../shared/types.ts';
import { type Fields, isFields } from '../lib/fields.ts';
import { writeJson } from '../lib/json-file.ts';
import { platform } from '../platform/index.ts';

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const at = (value: unknown, ...keys: string[]): unknown => keys.reduce<unknown>((current, key) => (isFields(current) ? current[key] : undefined), value);

function limit(value: unknown): Limit | undefined {
    const used = at(value, 'used_percentage');
    return typeof used === 'number' ? { used, resetsAt: num(at(value, 'resets_at')) * 1000 } : undefined;
}

function promptCache(value: unknown): PromptCache | undefined {
    const expiresAt = num(at(value, 'expires_at')) * 1000;
    return expiresAt > 0 ? { isWarm: at(value, 'warm') !== false, expiresAt } : undefined;
}

/** Reads what Claude Code passes to its status line. */
export function parseStatusInput(input: unknown, updatedAt: number): ClaudeStatus | undefined {
    const sessionId = at(input, 'session_id');
    if (typeof sessionId !== 'string') return undefined;
    if (at(input, 'context_window') === undefined) return undefined;
    const five = limit(at(input, 'rate_limits', 'five_hour'));
    const week = limit(at(input, 'rate_limits', 'seven_day'));
    const cache = promptCache(at(input, 'prompt_cache'));
    return {
        sessionId,
        updatedAt,
        model: String(at(input, 'model', 'display_name') ?? ''),
        effort: String(at(input, 'effort', 'level') ?? ''),
        contextUsed: num(at(input, 'context_window', 'used_percentage')),
        contextTokens: num(at(input, 'context_window', 'total_input_tokens')),
        contextSize: num(at(input, 'context_window', 'context_window_size')),
        cost: num(at(input, 'cost', 'total_cost_usd')),
        durationMs: num(at(input, 'cost', 'total_duration_ms')),
        added: num(at(input, 'cost', 'total_lines_added')),
        removed: num(at(input, 'cost', 'total_lines_removed')),
        ...(five ? { fiveHours: five } : {}),
        ...(week ? { week } : {}),
        ...(cache ? { cache } : {}),
    };
}

const KEEP = 14 * 86_400_000;
const RECENT = 10 * 60_000;

/**
 * Sits between Claude Code and the person's own status line: the numbers land in a file for the bar of
 * Vör. Only applies to windows of this app, Claude Code's settings stay untouched.
 */
export class ClaudeStatusFiles {
    private readonly folder: string;

    constructor(folder: string) {
        this.folder = join(folder, 'status');
        mkdirSync(this.folder, { recursive: true, mode: 0o700 });
        for (const name of readdirSync(this.folder)) if (Date.now() - statSync(join(this.folder, name)).mtimeMs > KEEP) rmSync(join(this.folder, name));
    }

    /** Settings for `--settings`; `original` keeps running if it should be shown as well. */
    settings(original: string, more: Fields = {}, callFile = ''): string {
        // Workers of a team would otherwise open in iTerm, here the app shows them itself.
        // With the agent view, “←” on an empty prompt moves the session into the background, out of reach of the app.
        return JSON.stringify({ ...more, teammateMode: 'in-process', disableAgentView: true, statusLine: { type: 'command', command: platform.claude.statusLine(this.folder, original, callFile), padding: 0 } });
    }

    /** On Windows the numbers come through the app itself, there is no script in between. */
    save(input: Fields): void {
        const id = String(input.session_id ?? '');
        if (/^[A-Za-z0-9-]+$/.test(id)) writeJson(join(this.folder, `${id}.json`), input);
    }

    /** Without these fields the numbers would be wrong, so such a file is not shown at all. */
    unreadable = false;

    read(): ClaudeStatus[] {
        this.unreadable = false;
        return readdirSync(this.folder)
            .filter((name) => name.endsWith('.json'))
            .flatMap((name) => {
                const path = join(this.folder, name);
                try {
                    const status = parseStatusInput(JSON.parse(readFileSync(path, 'utf8')), statSync(path).mtimeMs);
                    if (!status && Date.now() - statSync(path).mtimeMs < RECENT) this.unreadable = true;
                    return status ?? [];
                } catch {
                    return [];
                }
            })
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, 40);
    }
}

export function originalStatusLine(claudeFolder: string): string {
    const path = join(claudeFolder, 'settings.json');
    try {
        const command = existsSync(path) ? at(JSON.parse(readFileSync(path, 'utf8')), 'statusLine', 'command') : '';
        return typeof command === 'string' ? command : '';
    } catch {
        return '';
    }
}
