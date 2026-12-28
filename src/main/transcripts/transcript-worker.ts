import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import type { SearchHit, SessionDetail, StepDetail, WorkerReport } from '../../shared/types.ts';
import { isSubagent, subagentsOf, type SubagentFile } from './subagents.ts';
import { TextIndex } from './search.ts';
import type { SessionWork } from '../claude/session-work.ts';
import { feedFile, readRange } from './transcript-file.ts';
import { readShot, readStepDetail, TranscriptParser, type RawSummary } from './transcript-parser.ts';

export type WorkerRequest = { id: number; kind: 'watch'; sessionId: string } | { id: number; kind: 'search'; query: string } | { id: number; kind: 'work'; sessionId: string } | { id: number; kind: 'report'; sessionId: string } | { id: number; kind: 'step'; sessionId: string; stepId: string } | { id: number; kind: 'shot'; sessionId: string; stepId: string; index: number };
type Answer = SessionDetail | WorkerReport | SessionWork | StepDetail | SearchHit[] | string | null;
export type WorkerMessage = { kind: 'sessions'; sessions: RawSummary[]; complete: boolean } | { kind: 'detail'; detail: SessionDetail } | { kind: 'reply'; id: number; value: Answer };

interface CacheEntry {
    size: number;
    mtimeMs: number;
    summary: RawSummary;
}

interface Reader {
    parser: TranscriptParser;
    offset: number;
}

const { folder, cacheFile } = workerData as { folder: string; cacheFile: string };
const texts = new TextIndex(join(dirname(cacheFile), 'search'));
/** How many transcripts stay fully read: two side by side, the one before and what the master reads. */
const MAX_WATCHED = 6;
const POLL = 1200;
/** A working session changes something every moment, and the whole cache is written each time. What is missing after a crash is read again. */
const SAVE_EVERY = 30_000;
const CACHE_VERSION = 9;
const port = parentPort;
const cache = new Map<string, CacheEntry>(loadCache());
const readers = new Map<string, Reader>();
const watched = new Map<string, { path: string; reader: Reader }>();

function send(message: WorkerMessage): void {
    port?.postMessage(message);
}

function loadCache(): [string, CacheEntry][] {
    try {
        const saved = JSON.parse(readFileSync(cacheFile, 'utf8')) as { version: number; entries: [string, CacheEntry][] };
        return saved.version === CACHE_VERSION ? saved.entries : [];
    } catch {
        return [];
    }
}

let isUnsaved = false;
let savedAt = 0;

function saveCache(): void {
    if (!isUnsaved || Date.now() - savedAt < SAVE_EVERY) return;
    isUnsaved = false;
    savedAt = Date.now();
    mkdirSync(dirname(cacheFile), { recursive: true });
    writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ version: CACHE_VERSION, entries: [...cache] }));
    renameSync(`${cacheFile}.tmp`, cacheFile);
}

interface Found {
    path: string;
    size: number;
    mtimeMs: number;
    worker?: Pick<SubagentFile, 'lead' | 'name' | 'task' | 'finished'>;
}

let hasScanned = false;

function transcripts(): Found[] {
    const found: Found[] = [];
    if (!existsSync(folder)) return found;
    for (const project of readdirSync(folder, { withFileTypes: true })) {
        if (!project.isDirectory()) continue;
        for (const name of readdirSync(join(folder, project.name))) {
            if (!name.endsWith('.jsonl')) continue;
            const path = join(folder, project.name, name);
            const { size, mtimeMs } = statSync(path);
            found.push({ path, size, mtimeMs });
            for (const { lead, name: worker, task, finished, ...file } of subagentsOf(join(folder, project.name), idOf(path))) found.push({ ...file, worker: { lead, name: worker, task, finished } });
        }
    }
    return found.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

const idOf = (path: string) => basename(path, '.jsonl');
const pathOf = (sessionId: string) => [...cache.keys()].find((path) => idOf(path) === sessionId);

function publish(complete: boolean): void {
    send({ kind: 'sessions', sessions: [...cache.values()].map((entry) => entry.summary).filter((summary) => summary.updatedAt > 0), complete });
}

/** Catch up on new and changed transcripts; the first time interim states come in, the latest first. */
function scan(): void {
    const files = transcripts();
    const present = new Set(files.map((file) => file.path));
    let changed = 0;
    for (const path of cache.keys()) if (!present.has(path) && cache.delete(path)) changed++;
    let shown = Date.now();
    for (const { path, size, mtimeMs, worker } of files) {
        const known = cache.get(path);
        if (known?.size === size && known.mtimeMs === mtimeMs && known.summary.finished === worker?.finished) continue;
        let reader = readers.get(path);
        const isNew = !reader || reader.offset > size;
        if (!reader || isNew) reader = { parser: new TranscriptParser(idOf(path), false, isSubagent(path)), offset: 0 };
        reader.offset = feedFile(reader.parser, path, reader.offset, true);
        texts.write(idOf(path), reader.parser.takeTexts(), isNew);
        readers.set(path, reader);
        const summary = reader.parser.summary();
        cache.set(path, { size, mtimeMs, summary: worker ? { ...summary, title: worker.name, lead: worker.lead, finished: worker.finished, ...(worker.task ? { task: worker.task } : {}) } : summary });
        changed++;
        if (Date.now() - shown > 700) {
            publish(false);
            shown = Date.now();
        }
    }
    if (changed === 0 && hasScanned) return;
    hasScanned = true;
    texts.keep(new Set([...cache.keys()].map(idOf)));
    publish(true);
    isUnsaved = true;
}

function open(path: string): { path: string; reader: Reader } {
    const entry = { path, reader: { parser: new TranscriptParser(idOf(path), true, isSubagent(path)), offset: 0 } };
    entry.reader.offset = feedFile(entry.reader.parser, path, 0, false);
    return entry;
}

function catchUp(sessionId: string): void {
    const entry = watched.get(sessionId);
    if (!entry) return;
    const size = statSync(entry.path, { throwIfNoEntry: false })?.size;
    if (size === undefined || size === entry.reader.offset) return;
    if (size < entry.reader.offset) entry.reader = { parser: new TranscriptParser(sessionId, true, isSubagent(entry.path)), offset: 0 };
    const before = entry.reader.offset;
    entry.reader.offset = feedFile(entry.reader.parser, entry.path, before, false);
    if (entry.reader.offset !== before) send({ kind: 'detail', detail: entry.reader.parser.detail() });
}

function watch(sessionId: string): SessionDetail | null {
    const path = pathOf(sessionId);
    if (!path) return null;
    const entry = watched.get(sessionId) ?? open(path);
    // Sorted in again the session is at the end, the one unused the longest drops out at the front.
    watched.delete(sessionId);
    watched.set(sessionId, entry);
    const oldest = watched.keys().next().value;
    if (watched.size > MAX_WATCHED && oldest !== undefined) watched.delete(oldest);
    return entry.reader.parser.detail();
}

function rangesOf(sessionId: string, stepId: string) {
    const entry = watched.get(sessionId);
    const ranges = entry?.reader.parser.ranges.get(stepId);
    return entry && ranges && { path: entry.path, ...ranges };
}

function ownWork(sessionId: string): SessionWork | undefined {
    catchUp(sessionId);
    const path = pathOf(sessionId);
    const entry = watched.get(sessionId) ?? (path ? open(path) : undefined);
    return entry?.reader.parser.work();
}

/** What the session changed, including what its workers changed for it. */
function work(sessionId: string): SessionWork | null {
    const own = ownWork(sessionId);
    if (!own) return null;
    const workers = [...cache.values()].filter(({ summary }) => summary.lead === sessionId).flatMap(({ summary }) => ownWork(summary.id) ?? []);
    return { startedAt: own.startedAt, edited: [own, ...workers].flatMap((part) => part.edited), commandTimes: [own, ...workers].flatMap((part) => part.commandTimes), removals: [own, ...workers].flatMap((part) => part.removals) };
}

/** Only looks it up and remembers nothing, otherwise browsing the team pushes out the open session. */
function report(sessionId: string): WorkerReport | null {
    const path = pathOf(sessionId);
    if (!path || !isSubagent(path)) return null;
    catchUp(sessionId);
    return (watched.get(sessionId) ?? open(path)).reader.parser.report();
}

function search(query: string): SearchHit[] {
    const newest = [...cache.values()].sort((a, b) => b.mtimeMs - a.mtimeMs).map((entry) => entry.summary.id);
    return texts.find(query, newest);
}

function answer(request: WorkerRequest): Answer {
    if (request.kind === 'search') return search(request.query);
    if (request.kind === 'work') return work(request.sessionId);
    if (request.kind === 'report') return report(request.sessionId);
    if (request.kind === 'watch') return watch(request.sessionId);
    const place = rangesOf(request.sessionId, request.stepId);
    if (request.kind === 'step') return place ? readStepDetail(request.stepId, readRange(place.path, place.use), place.result && readRange(place.path, place.result)) : { input: '', output: '' };
    return place?.result ? readShot(request.stepId, request.index, readRange(place.path, place.result)) : '';
}

port?.on('message', (request: WorkerRequest) => {
    let value: Answer = null;
    try {
        value = answer(request);
    } catch (error) {
        console.error('[verlauf]', error);
    }
    send({ kind: 'reply', id: request.id, value });
});

function tick(): void {
    try {
        scan();
        saveCache();
        for (const sessionId of watched.keys()) catchUp(sessionId);
    } catch (error) {
        console.error('[verlauf]', error);
    }
    setTimeout(tick, POLL);
}

if (cache.size) publish(false);
tick();
