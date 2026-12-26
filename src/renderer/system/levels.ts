import type { SystemLoad } from '../../shared/system.ts';

const LOW_DISK = 40e9;

/** Used in percent, and from when on it gets tight; the same limits everywhere in the app. */
export function levelsOf({ cpu, memoryUsed, memoryTotal, diskFree, diskTotal }: SystemLoad) {
    const memory = Math.round((memoryUsed / memoryTotal) * 100);
    const disk = Math.round((1 - diskFree / diskTotal) * 100);
    return {
        cpu: { share: cpu, isTight: cpu >= 85 },
        memory: { share: memory, isTight: memory >= 88 },
        disk: { share: disk, isTight: disk >= 90 || diskFree < LOW_DISK },
    };
}
