import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectDisk } from '../../shared/project.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';

const LOOK_AGAIN = 30_000;

/** What is on disk for the project; read again as soon as something moves there. */
export function useProjectDisk(path: string, main: string): { disk: ProjectDisk | undefined; reload: () => void } {
    const [disk, setDisk] = useState<ProjectDisk>();
    const stamp = useStore((state) => state.data.projects.filter((project) => project.path === main || project.worktreeOf === main).map(({ path: place, branch, changed, ahead, lastCommitAt }) => [place, branch, changed, ahead, lastCommitAt].join()).join(' '));
    const isMounted = useRef(true);
    const reload = useCallback(() => {
        void attempt(() => api.request('projectDisk', path)).then((next) => next && isMounted.current && setDisk(next));
    }, [path]);
    useEffect(() => {
        isMounted.current = true;
        const timer = setInterval(reload, LOOK_AGAIN);
        return () => {
            isMounted.current = false;
            clearInterval(timer);
        };
    }, [reload]);
    useEffect(reload, [reload, stamp]);
    return { disk, reload };
}

/** Size of the folders, one after the other, because counting puts load on the disk. */
export function useFolderSizes(paths: string[]): Record<string, number> {
    const [sizes, setSizes] = useState<Record<string, number>>({});
    const key = paths.join('\n');
    useEffect(() => {
        let isCurrent = true;
        const read = async () => {
            for (const path of key.split('\n').filter(Boolean)) {
                const size = await api.request('folderSize', path).catch(() => 0);
                if (!isCurrent) return;
                setSizes((known) => ({ ...known, [path]: size }));
            }
        };
        void read();
        return () => {
            isCurrent = false;
        };
    }, [key]);
    return sizes;
}
