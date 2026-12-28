import { createContext, useContext } from 'react';
import type { SharedRepo } from '../../shared/devices.ts';
import type { CommitList, DiffOverview, DiffScope, StepDetail } from '../../shared/types.ts';
import { api } from './api.ts';

/** Where the diff and the steps of a window come from. Without a provider from this computer. */
export interface WorkSource {
    diff: (repo: string, scope: DiffScope, sessionId?: string) => Promise<DiffOverview>;
    patch: (repo: string, scope: DiffScope, path: string, sessionId?: string) => Promise<string>;
    commits: (repo: string, amount: number) => Promise<CommitList>;
    step: (sessionId: string, stepId: string) => Promise<StepDetail>;
    /** The repos of another device. Files there cannot be opened in the editor here. */
    elsewhere?: SharedRepo[];
}

const HERE: WorkSource = {
    diff: (...args) => api.request('diff', ...args),
    patch: (...args) => api.request('patch', ...args),
    commits: (...args) => api.request('commits', ...args),
    step: (...args) => api.request('stepDetail', ...args),
};

export const WorkSourceContext = createContext<WorkSource>(HERE);
export const useWorkSource = () => useContext(WorkSourceContext);

export const remoteSource = (window: string, elsewhere: SharedRepo[]): WorkSource => ({
    diff: (repo, scope) => api.request('remoteDiff', window, repo, scope),
    patch: (repo, scope, path) => api.request('remotePatch', window, repo, scope, path),
    commits: (repo, amount) => api.request('remoteCommits', window, repo, amount),
    step: (_sessionId, stepId) => api.request('remoteStep', window, stepId),
    elsewhere,
});
