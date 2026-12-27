import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { platform } from '../platform/index.ts';

export function mergePaths(...paths: string[]): string {
    return [...new Set(paths.flatMap((path) => path.split(delimiter)).filter((folder) => platform.programs.isFullPath(folder)))].join(delimiter);
}

export function findTool(name: string, path = process.env.PATH ?? ''): string | undefined {
    return mergePaths(path, platform.programs.usual.join(delimiter))
        .split(delimiter)
        .flatMap((folder) => platform.programs.fileNames(name).map((file) => join(folder, file)))
        .find((file) => existsSync(file));
}

export async function loadLoginPath(): Promise<void> {
    process.env.PATH = mergePaths(await platform.programs.loginPath(), process.env.PATH ?? '', platform.programs.usual.join(delimiter));
}
