import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { byAlphabet } from '../../shared/words.ts';

const PICTURE = /\.(jpe?g|png|webp|gif|heic|heif|avif|tiff?)$/i;
const MOST = 1000;

/** All pictures from the chosen folders and files, subfolders are left out. */
export function findPictures(paths: string[]): string[] {
    return paths
        .filter((path) => existsSync(path))
        .flatMap((path) => (statSync(path).isDirectory() ? readdirSync(path).filter((name) => !name.startsWith('.')).sort((a, b) => byAlphabet(a, b, { numeric: true })).map((name) => join(path, name)) : [path]))
        .filter((path) => PICTURE.test(path))
        .slice(0, MOST);
}
