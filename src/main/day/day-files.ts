import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dayOf, type DayPlan } from '../../shared/day.ts';
import { isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const FILE = /^(?:day|tag)-(\d{4}-\d{2}-\d{2})\.md$/;
const MOST_BYTES = 200_000;
/** An older plan no longer applies, but it should survive a long weekend. */
const PLAN_DAYS = 7;
const TOMORROW = /^(#{1,6})\s+(?:was\s+|plan\s+für\s+)?morgen(?![\p{L}\p{N}])|^(#{1,6})\s+(?:plan\s+for\s+)?tomorrow(?![\p{L}\p{N}])/iu;

const inHome = (folder: string) => (folder === '~' || folder.startsWith('~/') ? join(homedir(), folder.slice(1)) : folder);
/** `tag` is the German name, some skills write it. */
export function dayPath(folder: string, date: string): string {
    const [own = '', german = ''] = ['day', 'tag'].map((word) => join(inHome(folder), `${word}-${date}.md`));
    return !existsSync(own) && existsSync(german) ? german : own;
}

function explain(error: unknown, folder: string): Error {
    const code = isFields(error) ? error.code : undefined;
    if (code === 'EPERM' || code === 'EACCES') return new Error(t.app.macosDoesNotLet(folder));
    return new Error(t.app.cantBeRead(folder));
}

const isMissing = (error: unknown) => isFields(error) && error.code === 'ENOENT';

/** The written review of a day, empty if there is none. */
export function readDayFile(folder: string, date: string): string {
    if (!folder) return '';
    const path = dayPath(folder, date);
    try {
        const info = statSync(path);
        if (!info.isFile() || info.size > MOST_BYTES) return '';
        return readFileSync(path, 'utf8').trim();
    } catch (error) {
        if (isMissing(error)) return '';
        throw explain(error, folder);
    }
}

/** The section “Morgen” or “Tomorrow” up to the next heading of the same level. */
export function planIn(text: string): string {
    const lines = text.split('\n');
    const start = lines.findIndex((line) => TOMORROW.test(line));
    if (start < 0) return '';
    const level = /^#+/.exec(lines[start] ?? '')?.[0].length ?? 1;
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => (/^(#{1,6})\s/.exec(line)?.[1]?.length ?? 7) <= level);
    return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
}

/** The latest plan. In the morning it is yesterday's for today, after work the one for tomorrow. */
export function readPlan(folder: string, now = Date.now()): DayPlan | null {
    if (!folder) return null;
    const today = dayOf(now);
    const earliest = dayOf(new Date(now).setDate(new Date(now).getDate() - PLAN_DAYS));
    let names: string[] = [];
    try {
        names = readdirSync(inHome(folder));
    } catch (error) {
        if (isMissing(error)) return null;
        throw explain(error, folder);
    }
    const from = names.flatMap((name) => FILE.exec(name)?.[1] ?? []).filter((date) => date >= earliest && date <= today).sort().at(-1);
    const text = from ? planIn(readDayFile(folder, from)) : '';
    return from && text ? { from, isForToday: from !== today, text } : null;
}
