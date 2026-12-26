import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, isAbsolute, join } from 'node:path';
import type { ShownImage } from '../../shared/images.ts';
import { isFields } from '../lib/fields.ts';
import { SpokenError, t } from '../../texts/index.ts';

const MOST_IMAGES = 8;
const MOST_BYTES = 20 * 1024 * 1024;
const MOST_TITLE = 60;

/** Only formats without code of their own. The beginning of the file says what it is, not its name. */
export function imageType(head: Buffer): string | undefined {
    const starts = (bytes: number[], from = 0) => bytes.every((byte, index) => head[from + index] === byte);
    const word = (from: number, text: string) => head.toString('latin1', from, from + text.length) === text;
    if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
    if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
    if (word(0, 'GIF87a') || word(0, 'GIF89a')) return 'image/gif';
    if (word(0, 'RIFF') && word(8, 'WEBP')) return 'image/webp';
    return undefined;
}

/** Reads through one open handle so that nothing is swapped between checking and reading. */
async function withImage<T>(path: string, work: (read: () => Promise<Buffer>, type: string) => Promise<T>): Promise<T> {
    // Opened without waiting, because a pipe at this path would otherwise block the app.
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK).catch(() => {
        throw new SpokenError(() => t.sessions.doesNotExistOrCant(path));
    });
    try {
        const info = await file.stat();
        if (!info.isFile()) throw new SpokenError(() => t.sessions.isNotAFile(path));
        if (info.size > MOST_BYTES) throw new SpokenError(() => t.sessions.isTooLargeAtMost(path, MOST_BYTES / 1024 / 1024));
        const head = Buffer.alloc(16);
        await file.read(head, 0, head.length, 0);
        const type = imageType(head);
        if (!type) throw new SpokenError(() => t.sessions.isNotAnImagePng(path));
        return await work(async () => {
            const content = Buffer.alloc(info.size);
            const { bytesRead } = await file.read(content, 0, info.size, 0);
            return content.subarray(0, bytesRead);
        }, type);
    } finally {
        await file.close();
    }
}

/** Checks what Claude wants to show. If one is wrong, none appears, otherwise a variant would be missing silently. */
export async function checkImages(value: unknown): Promise<ShownImage[]> {
    const wanted = Array.isArray(value) ? value.filter(isFields) : [];
    if (wanted.length === 0) throw new SpokenError(() => t.sessions.atLeastOneImage);
    if (wanted.length > MOST_IMAGES) throw new SpokenError(() => t.sessions.atMostImagesAtOnce(MOST_IMAGES));
    return Promise.all(
        wanted.map(async (entry): Promise<ShownImage> => {
            const given = String(entry.path ?? '').trim();
            const path = given.startsWith('~/') ? join(homedir(), given.slice(2)) : given;
            if (!isAbsolute(path)) throw new SpokenError(() => t.sessions.isNotAFullPath(given));
            await withImage(path, async () => undefined);
            const title = String(entry.title ?? '').replace(/\s+/g, ' ').trim().slice(0, MOST_TITLE);
            return { path, title: title || basename(path, extname(path)) };
        }),
    );
}

export const readImage = (path: string): Promise<string> => withImage(path, async (read, type) => `data:${type};base64,${(await read()).toString('base64')}`);
