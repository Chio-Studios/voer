import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';
import { platform } from '../platform/index.ts';

export interface AppInfo {
    /** The folder of the finished app, on the Mac `Voer.app`. Empty if it runs straight from the source folder. */
    bundle: string;
    source: string;
    /** It was built from a source folder that is no longer there. */
    isSourceGone?: boolean;
    commit: string;
    version: string;
    /** Only builds for checks may be controlled from outside. */
    isDebuggable: boolean;
}

/** `now` says where a folder is today, the source folder may have moved since the build. */
export function readAppInfo(executable: string, appPath: string, now: (path: string) => string = (path) => path): AppInfo {
    const bundle = platform.app.folderOf(executable);
    const saved = readJson(join(appPath, 'package.json'));
    const words = (key: string) => (isFields(saved) && typeof saved[key] === 'string' ? saved[key] : '');
    const source = bundle ? now(words('source')) : appPath;
    const isThere = existsSync(join(source, 'scripts/make-app.mjs'));
    return { bundle, source: isThere ? source : '', ...(source && !isThere ? { isSourceGone: true } : {}), commit: words('commit'), version: words('version'), isDebuggable: !bundle || (isFields(saved) && saved.isDebuggable === true) };
}
