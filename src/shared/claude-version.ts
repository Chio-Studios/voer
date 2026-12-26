/** Versions of Claude Code this app was tested with. Its files are an internal format and can change with any update. */
export const TESTED = { oldest: '2.1.314', newest: '2.1.358' };

/** `newer`: only a later patch, usually fine. `unknown`: another major or minor version, or not readable at all. */
export type VersionFit = 'ok' | 'old' | 'newer' | 'unknown';

const partsOf = (version: string) => /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);

export function compareVersions(a: string, b: string): number {
    const [one, two] = [partsOf(a) ?? [], partsOf(b) ?? []];
    return [0, 1, 2].map((index) => (one[index] ?? -1) - (two[index] ?? -1)).find((difference) => difference !== 0) ?? 0;
}

export function versionFit(version: string): VersionFit {
    const parts = partsOf(version);
    if (!parts) return 'unknown';
    if (compareVersions(version, TESTED.oldest) < 0) return 'old';
    if (compareVersions(version, TESTED.newest) <= 0) return 'ok';
    const [major, minor] = partsOf(TESTED.newest) ?? [];
    return parts[0] === major && parts[1] === minor ? 'newer' : 'unknown';
}
