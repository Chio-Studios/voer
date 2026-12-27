import type { Disk, SystemLoad } from '../../shared/system.ts';

const LOW_DISK = 40e9;

/** Share used, and whether it gets tight; the same limits for every disk. */
export function diskLevel({ free, total }: Disk) {
    const share = Math.round((1 - free / total) * 100);
    return { share, isTight: share >= 90 || free < LOW_DISK };
}

/** Used in percent, and from when on it gets tight; the same limits everywhere in the app. */
export function levelsOf({ cpu, memoryUsed, memoryTotal, disks }: SystemLoad) {
    const memory = Math.round((memoryUsed / memoryTotal) * 100);
    return {
        cpu: { share: cpu, isTight: cpu >= 85 },
        memory: { share: memory, isTight: memory >= 88 },
        disk: diskLevel(disks[0]),
    };
}
