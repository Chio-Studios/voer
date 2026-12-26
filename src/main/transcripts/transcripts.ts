import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { SearchHit, SessionDetail, StepDetail, WorkerReport } from '../../shared/types.ts';
import type { SessionWork } from '../claude/session-work.ts';
import type { RawSummary } from './transcript-parser.ts';
import type { WorkerMessage, WorkerRequest } from './transcript-worker.ts';

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;

/** Access to the transcripts; reading happens in a thread of its own so that the interface stays smooth. */
export class Transcripts {
    sessions: RawSummary[] = [];
    complete = false;
    private readonly worker: Worker;
    private readonly waiting = new Map<number, (value: unknown) => void>();
    private nextId = 1;

    constructor(folder: string, cacheFile: string, onSessions: () => void, onDetail: (detail: SessionDetail) => void, onError: (error: unknown) => void) {
        this.worker = new Worker(join(import.meta.dirname, 'transcript-worker.js'), { workerData: { folder, cacheFile } });
        this.worker.on('error', onError);
        this.worker.on('message', (message: WorkerMessage) => {
            if (message.kind === 'detail') return onDetail(message.detail);
            if (message.kind === 'sessions') {
                this.sessions = message.sessions;
                this.complete ||= message.complete;
                return onSessions();
            }
            this.waiting.get(message.id)?.(message.value);
            this.waiting.delete(message.id);
        });
    }

    search(query: string): Promise<SearchHit[] | null> {
        return this.ask({ kind: 'search', query });
    }

    watch(sessionId: string): Promise<SessionDetail | null> {
        return this.ask({ kind: 'watch', sessionId });
    }

    work(sessionId: string): Promise<SessionWork | null> {
        return this.ask({ kind: 'work', sessionId });
    }

    report(sessionId: string): Promise<WorkerReport | null> {
        return this.ask({ kind: 'report', sessionId });
    }

    step(sessionId: string, stepId: string): Promise<StepDetail> {
        return this.ask({ kind: 'step', sessionId, stepId });
    }

    shot(sessionId: string, stepId: string, index: number): Promise<string> {
        return this.ask({ kind: 'shot', sessionId, stepId, index });
    }

    private ask<T>(request: WithoutId<WorkerRequest>): Promise<T> {
        const id = this.nextId++;
        return new Promise((resolve) => {
            this.waiting.set(id, (value) => resolve(value as T));
            this.worker.postMessage({ ...request, id });
        });
    }
}
