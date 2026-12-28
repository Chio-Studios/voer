import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

/** Where a check finds what would have opened, one address per line. */
export const OPENED = 'opened.log';

interface Outside {
    /** Set while a check runs without a window. */
    isHidden: boolean;
    folder: string;
    open: (url: string) => Promise<void>;
}

export const isWeb = (url: string): boolean => /^https?:\/\//.test(url);

/** The only way to the person's browser. A check must never open anything there, it only leaves a note. */
export async function openOutside(url: string, { isHidden, folder, open }: Outside): Promise<void> {
    if (!isWeb(url)) return;
    if (isHidden) appendFileSync(join(folder, OPENED), `${url}\n`);
    else await open(url);
}
