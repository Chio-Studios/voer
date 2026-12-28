import { createContext, useContext } from 'react';
import type { SharedRepo } from '../../shared/devices.ts';
import type { DiffImage, ImageSide } from '../../shared/diff-image.ts';
import type { CommitList, DiffOverview, DiffScope, StepDetail } from '../../shared/types.ts';
import { api } from './api.ts';
import { LastAnswers } from './last-answers.ts';
import { getState } from './store.ts';

interface PictureArea {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Where the diff and the steps of a window come from. Without a provider from this computer. */
export interface WorkSource {
    diff: (repo: string, scope: DiffScope, sessionId?: string) => Promise<DiffOverview>;
    patch: (repo: string, scope: DiffScope, path: string, sessionId?: string) => Promise<string>;
    image: (repo: string, scope: DiffScope, path: string, side: ImageSide, sessionId?: string) => Promise<DiffImage | null>;
    commits: (repo: string, amount: number) => Promise<CommitList>;
    step: (sessionId: string, stepId: string) => Promise<StepDetail>;
    /** A picture of a preview as a file Claude can read, so it lies where Claude runs. */
    picture: (webContentsId: number, area?: PictureArea) => Promise<string>;
}

const HERE: WorkSource = {
    diff: (...args) => api.request('diff', ...args),
    patch: (...args) => api.request('patch', ...args),
    image: (...args) => api.request('diffImage', ...args),
    commits: (...args) => api.request('commits', ...args),
    step: (...args) => api.request('stepDetail', ...args),
    picture: (...args) => api.request('capturePreview', ...args),
};

export const WorkSourceContext = createContext<WorkSource>(HERE);
export const useWorkSource = () => useContext(WorkSourceContext);

/** The repos of another device, missing for this computer. Apart from the source, because their numbers change all the time. */
export const ElsewhereContext = createContext<SharedRepo[] | undefined>(undefined);
export const useElsewhere = () => useContext(ElsewhereContext);

const last = new LastAnswers();

export function remoteSource(window: string): WorkSource {
    const deviceId = window.slice(0, window.indexOf('/'));
    const isAway = () => getState().data.remotes.some((session) => session.deviceId === deviceId && session.isAway);
    const ask = <T>(name: string, args: (string | number)[], load: () => Promise<T>) => last.ask(JSON.stringify([window, name, ...args]), isAway, load);
    return {
        diff: (repo, scope) => ask('diff', [repo, scope], () => api.request('remoteDiff', window, repo, scope)),
        patch: (repo, scope, path) => ask('patch', [repo, scope, path], () => api.request('remotePatch', window, repo, scope, path)),
        image: (repo, scope, path, side) => ask('image', [repo, scope, path, side], () => api.request('remoteImage', window, repo, scope, path, side)),
        commits: (repo, amount) => ask('commits', [repo, amount], () => api.request('remoteCommits', window, repo, amount)),
        picture: (id, area) => api.request('remotePicture', `${window}/claude`, id, area),
        step: (_sessionId, stepId) => ask('step', [stepId], () => api.request('remoteStep', window, stepId)),
    };
}
