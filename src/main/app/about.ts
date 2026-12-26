import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AboutInfo } from '../../shared/about.ts';

export function readAbout(appPath: string, version: string): AboutInfo {
    const text = (name: string) => readFileSync(join(appPath, name), 'utf8').trim();
    return { version, electron: process.versions.electron ?? '', license: `${text('NOTICE')}\n\n${text('LICENSE')}`, parts: text('LICENSES.md') };
}

/** Only the built app has the licenses in a folder of their own, in the source folder they are in the packages. */
export function licenseFolder(appPath: string): string {
    const built = join(appPath, 'licenses/electron');
    return existsSync(built) ? built : join(appPath, 'node_modules/electron/dist/LICENSE');
}
