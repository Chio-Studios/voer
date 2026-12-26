import { KEEP_RESULT, targetKey, type Watch, type WatchState, type WatchTarget } from '../../shared/watches.ts';
import type { Snapshot } from '../../shared/types.ts';
import { isFields, type Fields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

const KINDS: WatchTarget['kind'][] = ['build', 'deploy', 'pull'];
const STATES: WatchState[] = ['running', 'ok', 'failed', 'cancelled'];
const MOST = 50;
const MOST_STOPPED = 20;

export type GitHubData = Pick<Snapshot, 'github' | 'builds' | 'buildsAt'>;

export interface OwnWatch extends Watch {
    target: WatchTarget;
    /** Finished, but the session that should carry on does not know it yet. */
    isOwed?: boolean;
}

export function readTarget(value: unknown): WatchTarget | undefined {
    const kind = isFields(value) ? KINDS.find((known) => known === value.kind) : undefined;
    if (!isFields(value) || !kind || typeof value.repo !== 'string' || typeof value.id !== 'string') return undefined;
    return { kind, repo: value.repo, id: value.id };
}

function readWatch(value: Fields): OwnWatch[] {
    const target = readTarget(value.target);
    const state = STATES.find((known) => known === value.state);
    if (!target || !state || typeof value.startedAt !== 'number') return [];
    return [
        {
            id: targetKey(target),
            kind: target.kind,
            title: String(value.title ?? ''),
            state,
            startedAt: value.startedAt,
            target,
            url: String(value.url ?? ''),
            ...(typeof value.endedAt === 'number' ? { endedAt: value.endedAt } : {}),
            ...(typeof value.nextTerminalId === 'string' ? { nextTerminalId: value.nextTerminalId } : {}),
            ...(value.isOwed === true ? { isOwed: true } : {}),
        },
    ];
}

interface Found {
    state: WatchState;
    title: string;
    url: string;
}

/** How something on GitHub is doing according to the last query; `undefined` if that says nothing about it. */
export function look({ kind, repo, id }: WatchTarget, { github, builds, buildsAt }: GitHubData): Found | 'gone' | undefined {
    if (kind === 'build') {
        const build = builds.find((entry) => entry.repo === repo && String(entry.id) === id);
        return build ? { state: build.state, title: build.name, url: build.url } : buildsAt > 0 ? 'gone' : undefined;
    }
    if (github.updatedAt === 0) return undefined;
    // With a warning part of the answer may be missing, then absence proves nothing.
    const absent = github.warnings.length > 0 || github.error ? undefined : 'gone';
    if (kind === 'deploy') {
        const deploy = github.deploys.find((entry) => entry.kind === 'deploy' && entry.repo === repo && entry.name === id);
        return deploy ? { state: deploy.state, title: deploy.name, url: deploy.url } : absent;
    }
    const pull = github.pulls.find((entry) => entry.repo === repo && String(entry.number) === id);
    if (!pull) return absent;
    return { state: pull.checks === 'none' ? 'running' : pull.checks, title: pull.title, url: pull.url };
}

/** What the person has created themselves, on disk so that it survives a restart. */
export class WatchList {
    entries: OwnWatch[];
    /** Wakeups cancelled from here, the transcript does not know about that. */
    stopped: string[];
    private readonly path: string;

    constructor(path: string) {
        this.path = path;
        const saved = readJson(path);
        const { own, stopped } = isFields(saved) ? saved : { own: [], stopped: [] };
        this.entries = Array.isArray(own) ? own.filter(isFields).flatMap(readWatch) : [];
        this.stopped = Array.isArray(stopped) ? stopped.filter((id) => typeof id === 'string') : [];
    }

    add(target: WatchTarget, { title, url }: Found): void {
        const id = targetKey(target);
        if (this.entries.some((entry) => entry.id === id && entry.state === 'running')) return;
        this.save([...this.entries.filter((entry) => entry.id !== id), { id, kind: target.kind, title, state: 'running' as const, startedAt: Date.now(), target, url }].slice(-MOST));
    }

    remove(id: string): boolean {
        const rest = this.entries.filter((entry) => entry.id !== id);
        const isKnown = rest.length < this.entries.length;
        if (isKnown) this.save(rest);
        return isKnown;
    }

    /** Which window carries on afterwards, empty for none. */
    setNext(id: string, terminalId: string): void {
        const change = ({ nextTerminalId: _before, ...entry }: OwnWatch): OwnWatch => (terminalId ? { ...entry, nextTerminalId: terminalId } : entry);
        this.save(this.entries.map((entry) => (entry.id === id && entry.state === 'running' ? change(entry) : entry)));
    }

    settle(id: string): void {
        this.save(this.entries.map(({ isOwed, ...entry }) => (entry.id !== id && isOwed ? { ...entry, isOwed } : entry)));
    }

    rememberStopped(id: string): void {
        this.stopped = [...this.stopped, id].slice(-MOST_STOPPED);
        this.save(this.entries);
    }

    /** Compares with the last query and returns what has finished since. */
    check(data: GitHubData, now = Date.now()): OwnWatch[] {
        const ended: OwnWatch[] = [];
        const next = this.entries.flatMap((entry): OwnWatch[] => {
            if (entry.endedAt !== undefined) return entry.isOwed || now - entry.endedAt < KEEP_RESULT ? [entry] : [];
            const found = look(entry.target, data);
            if (!found || (found !== 'gone' && found.state === 'running')) return [entry];
            const done: OwnWatch = { ...entry, state: found === 'gone' ? 'cancelled' : found.state, endedAt: now, ...(entry.nextTerminalId ? { isOwed: true } : {}) };
            ended.push(done);
            return [done];
        });
        if (ended.length > 0 || next.length !== this.entries.length) this.save(next);
        return ended;
    }

    private save(entries: OwnWatch[]): void {
        this.entries = entries;
        writeJson(this.path, { own: entries, stopped: this.stopped });
    }
}
