import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { readJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';
import { APP_NAME } from '../../shared/product.ts';

export interface AppInfo {
    /** The program as a `Voer.app` folder, empty if it runs straight from the source folder. */
    bundle: string;
    source: string;
    commit: string;
    version: string;
    /** Only builds for checks may be controlled from outside. */
    isDebuggable: boolean;
}

export const executableOf = (bundle: string) => join(bundle, 'Contents/MacOS', APP_NAME);

/** `now` says where a folder is today, the source folder may have moved since the build. */
export function readAppInfo(executable: string, appPath: string, now: (path: string) => string = (path) => path): AppInfo {
    const outer = resolve(dirname(executable), '../..');
    const bundle = basename(outer) === `${APP_NAME}.app` ? outer : '';
    const saved = readJson(join(appPath, 'package.json'));
    const words = (key: string) => (isFields(saved) && typeof saved[key] === 'string' ? saved[key] : '');
    const source = bundle ? now(words('source')) : appPath;
    return { bundle, source: existsSync(join(source, 'scripts/make-app.mjs')) ? source : '', commit: words('commit'), version: words('version'), isDebuggable: !bundle || (isFields(saved) && saved.isDebuggable === true) };
}
