import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { compareVersions } from '../../shared/claude-version.ts';
import type { Release } from '../../shared/desk.ts';
import { APP_NAME } from '../../shared/product.ts';
import { isFields } from '../lib/fields.ts';
import { platform } from '../platform/index.ts';
import type { ReleaseFiles } from '../platform/platform.ts';
import { UPDATE_KEYS } from '../../shared/update-keys.ts';
import { isSealed } from './seal.ts';
import { SpokenError, t } from '../../texts/index.ts';

const REPO = 'Chio-Studios/voer';
export const GITHUB = { api: 'https://api.github.com', files: 'https://github.com' };
const MOST_BYTES = 600 * 1024 * 1024;
const MOST_NOTES = 20_000;
const ANSWERS_WITHIN = 20_000;
const SUMS = 'SHA256SUMS.txt';
const SEAL = '.sig';
const MOST_TEXT = 100_000;

export interface FoundRelease extends Release {
    zip: string;
    sums: string;
    /** Name of the file, it is also in the list of checksums. */
    file: string;
    /** Address of the seal, where the system has no signature of its own. */
    seal?: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

const placeOf = (files: string) => `${files}/${REPO}/releases/`;

/** The latest release with a plain version number, whether or not there are files for this computer. */
function readPublished(answer: unknown, files: string): Release | undefined {
    if (!isFields(answer) || answer.draft === true || answer.prerelease === true) return undefined;
    const version = /^v(\d+\.\d+\.\d+)$/.exec(text(answer.tag_name))?.[1];
    if (!version) return undefined;
    const url = text(answer.html_url);
    return { version, notes: text(answer.body).slice(0, MOST_NOTES), url: url.startsWith(placeOf(files)) ? url : `${placeOf(files)}latest` };
}

/** The latest release, if this app can use it: both files there, everything from our own repo. */
export function readRelease(answer: unknown, arch: string, files = GITHUB.files, { fileOf, isSealed: hasSeal }: Pick<ReleaseFiles, 'fileOf' | 'isSealed'> = platform.app.release): FoundRelease | undefined {
    const published = readPublished(answer, files);
    if (!published || !isFields(answer)) return undefined;
    const file = fileOf(published.version, arch);
    const addressOf = (name: string) => (Array.isArray(answer.assets) ? answer.assets : []).filter(isFields).flatMap((asset) => (asset.name === name ? text(asset.browser_download_url) : []))[0] ?? '';
    const [zip, sums, seal] = [addressOf(file), addressOf(SUMS), hasSeal ? addressOf(`${file}${SEAL}`) : undefined];
    if (![zip, sums, ...(seal === undefined ? [] : [seal])].every((address) => address.startsWith(`${placeOf(files)}download/`))) return undefined;
    return { ...published, zip, sums, file, ...(seal === undefined ? {} : { seal }) };
}

/** Checksums and seal are a few lines. Whoever sends more has something else in mind. */
async function smallText(response: Response): Promise<string> {
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of response.body ?? []) {
        size += part.length;
        if (size > MOST_TEXT) throw new SpokenError(() => t.app.downloadIsIncomplete);
        parts.push(part);
    }
    return Buffer.concat(parts).toString('utf8');
}

interface DownloadOptions {
    /** The running version. */
    version: string;
    folder: string;
    github?: typeof GITHUB;
    arch?: string;
    /** How the files of this system look and are checked. */
    files?: ReleaseFiles;
    check?: ReleaseFiles['check'];
    /** Whose seal counts. */
    keys?: readonly string[];
    /** Nothing is ever loaded, so it also counts if there are no files for this computer. */
    isOnlyLooking?: boolean;
}

/** New versions from GitHub Releases. Asks without any sign-in and tells GitHub nothing about this Mac. */
export class Downloads {
    private readonly options: Required<DownloadOptions>;
    /** What GitHub said last, to be remembered and read again with `recall`. */
    answer: unknown;

    constructor(options: DownloadOptions) {
        this.options = { github: GITHUB, arch: process.arch, files: platform.app.release, check: (options.files ?? platform.app.release).check, keys: UPDATE_KEYS, isOnlyLooking: false, ...options };
    }

    private async ask(address: string, signal?: AbortSignal): Promise<Response> {
        const limit = AbortSignal.timeout(ANSWERS_WITHIN);
        const response = await fetch(address, { headers: { 'user-agent': APP_NAME, accept: 'application/vnd.github+json, */*' }, signal: signal ? AbortSignal.any([signal, limit]) : limit });
        if (!response.ok) throw new SpokenError(() => t.app.githubAnswersWith(response.status));
        return response;
    }

    /** Checks an answer from GitHub, just now or remembered. Only a newer version, never an older one. */
    recall(answer: unknown): FoundRelease | undefined {
        const { github, arch, version, files, isOnlyLooking } = this.options;
        const published = isOnlyLooking ? readPublished(answer, github.files) : undefined;
        const release = published ? { ...published, zip: '', sums: '', file: '' } : readRelease(answer, arch, github.files, files);
        const isNewer = release !== undefined && compareVersions(release.version, version) > 0;
        this.answer = isNewer ? answer : undefined;
        return isNewer ? release : undefined;
    }

    /** Asks GitHub. */
    async find(): Promise<FoundRelease | undefined> {
        const { github } = this.options;
        const response = await this.ask(`${github.api}/repos/${REPO}/releases/latest`).catch((error: unknown) => {
            throw error instanceof SpokenError ? error : new SpokenError(() => t.app.githubIsUnreachable);
        });
        return this.recall(await response.json().catch(() => undefined));
    }

    /** Loads and checks it. The answer is the app, ready for the swap. */
    async load(release: FoundRelease, onProgress: (share: number) => void, signal: AbortSignal): Promise<string> {
        const { folder, version, check, files } = this.options;
        if (compareVersions(release.version, version) <= 0) throw new SpokenError(() => t.app.downloadIsNotGenuine);
        rmSync(folder, { recursive: true, force: true });
        const place = join(folder, release.version);
        mkdirSync(place, { recursive: true, mode: 0o700 });
        try {
            const sums = await smallText(await this.ask(release.sums, signal));
            const expected = sums.split('\n').map((line) => /^([0-9a-f]{64}) {2}(.+)$/.exec(line.trim())).find((match) => match?.[2] === release.file)?.[1];
            const archive = join(folder, release.file);
            if (!expected || (await this.save(release.zip, archive, onProgress, signal)) !== expected) throw new SpokenError(() => t.app.downloadIsIncomplete);
            // Before anything in it is unpacked or run.
            if (files.isSealed) await this.checkSeal(release, expected, signal);
            await files.unpack(archive, place);
            rmSync(archive, { force: true });
            const app = join(place, files.folder);
            if (!existsSync(app) || readdirSync(place).filter((name) => !name.startsWith('.') && name !== '__MACOSX').length !== 1) throw new SpokenError(() => t.app.downloadIsNotGenuine);
            await check(app, release.version);
            return app;
        } catch (error) {
            rmSync(folder, { recursive: true, force: true });
            throw error;
        }
    }

    private async checkSeal({ version, file, seal }: FoundRelease, sha256: string, signal: AbortSignal): Promise<void> {
        const words = seal ? await smallText(await this.ask(seal, signal)) : '';
        if (!isSealed({ version, file, sha256 }, words, this.options.keys)) throw new SpokenError(() => t.app.downloadIsNotGenuine);
    }

    private async save(address: string, path: string, onProgress: (share: number) => void, signal: AbortSignal): Promise<string> {
        const response = await fetch(address, { headers: { 'user-agent': APP_NAME }, signal });
        if (!response.ok || !response.body) throw new SpokenError(() => t.app.githubAnswersWith(response.status));
        const size = Number(response.headers.get('content-length')) || 0;
        const hash = createHash('sha256');
        let loaded = 0;
        const measure = async function* (chunks: AsyncIterable<Uint8Array>) {
            for await (const chunk of chunks) {
                loaded += chunk.length;
                if (loaded > MOST_BYTES) throw new SpokenError(() => t.app.downloadIsIncomplete);
                hash.update(chunk);
                yield chunk;
                if (size > 0) onProgress(Math.min(1, loaded / size));
            }
        };
        // Also fails if the disk is full or nobody may write there.
        await pipeline(response.body, measure, createWriteStream(path, { mode: 0o600 }), { signal });
        return hash.digest('hex');
    }
}
