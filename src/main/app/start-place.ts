import { statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

const isFolder = (path: string) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

/** Where choosing a folder begins: in what is entered. If that does not exist (yet), in the closest folder above it that does. */
export function startPlace(entered: string, home: string, otherwise: string | undefined): string | undefined {
    const text = entered.trim();
    const full = /^~(?=$|[\\/])/.test(text) ? join(home, text.slice(1)) : text;
    if (!isAbsolute(full)) return otherwise;
    for (let current = full; ; current = dirname(current)) {
        if (isFolder(current)) return current;
        if (current === dirname(current)) return otherwise;
    }
}
