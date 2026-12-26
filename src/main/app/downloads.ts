import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { compareVersions } from '../../shared/claude-version.ts';
import type { Release } from '../../shared/desk.ts';
import { APP_NAME } from '../../shared/product.ts';
import { isFields } from '../lib/fields.ts';
import { run } from '../lib/run.ts';
import { SpokenError, t } from '../../texts/index.ts';

const REPO = 'Chio-Studios/voer';
export const GITHUB = { api: 'https://api.github.com', files: 'https://github.com' };
/** The team that signs the app. Whoever takes over the account on GitHub still cannot sign with it. */
const TEAM = '6CDFVV2ZX7';
const ID = 'de.chio-studios.voer';
const MOST_BYTES = 600 * 1024 * 1024;
const MOST_NOTES = 20_000;
const ANSWERS_WITHIN = 20_000;
const SUMS = 'SHA256SUMS.txt';

export interface FoundRelease extends Release {
    zip: string;
    sums: string;
    /** Name of the file, it is also in the list of checksums. */
    file: string;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The latest release, if this app can use it: a plain version number, both files there, everything from our own repo. */
export function readRelease(answer: unknown, arch: string, files = GITHUB.files): FoundRelease | undefined {
    if (!isFields(answer) || answer.draft === true || answer.prerelease === true) return undefined;
    const version = /^v(\d+\.\d+\.\d+)$/.exec(text(answer.tag_name))?.[1];
    if (!version) return undefined;
    const file = `${APP_NAME}-${version}-${arch}.zip`;
    const addressOf = (name: string) => (Array.isArray(answer.assets) ? answer.assets : []).filter(isFields).flatMap((asset) => (asset.name === name ? text(asset.browser_download_url) : []))[0] ?? '';
    const [zip, sums] = [addressOf(file), addressOf(SUMS)];
    const place = `${files}/${REPO}/releases/`;
    if (![zip, sums].every((address) => address.startsWith(`${place}download/`))) return undefined;
    const url = text(answer.html_url);
    return { version, notes: text(answer.body).slice(0, MOST_NOTES), url: url.startsWith(place) ? url : `${place}latest`, zip, sums, file };
}

/** Genuine means: complete, signed by us, checked by Apple, and the version it claims to be. */
export async function checkApp(app: string, version: string): Promise<void> {
    const refuse = () => new SpokenError(() => t.app.downloadIsNotGenuine);
    const requirement = `=identifier "${ID}" and anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "${TEAM}" and notarized`;
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--check-notarization', '-R', requirement, app], { timeout: 120_000 }).catch(() => Promise.reject(refuse()));
    const own = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(app, 'Contents/Info.plist')]).catch(() => '');
    if (own.trim() !== version) throw refuse();
}

interface DownloadOptions {
    /** The running version. */
    version: string;
    folder: string;
    github?: typeof GITHUB;
    arch?: string;
    check?: typeof checkApp;
}

/** New versions from GitHub Releases. Asks without any sign-in and tells GitHub nothing about this Mac. */
export class Downloads {
    private readonly options: Required<DownloadOptions>;
    /** What GitHub said last, to be remembered and read again with `recall`. */
    answer: unknown;

    constructor(options: DownloadOptions) {
        this.options = { github: GITHUB, arch: process.arch, check: checkApp, ...options };
    }

    private async ask(address: string, signal?: AbortSignal): Promise<Response> {
        const limit = AbortSignal.timeout(ANSWERS_WITHIN);
        const response = await fetch(address, { headers: { 'user-agent': APP_NAME, accept: 'application/vnd.github+json, */*' }, signal: signal ? AbortSignal.any([signal, limit]) : limit });
        if (!response.ok) throw new SpokenError(() => t.app.githubAnswersWith(response.status));
        return response;
    }

    /** Checks an answer from GitHub, just now or remembered. Only a newer version, never an older one. */
    recall(answer: unknown): FoundRelease | undefined {
        const { github, arch, version } = this.options;
        const release = readRelease(answer, arch, github.files);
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
        const { folder, version, check } = this.options;
        if (compareVersions(release.version, version) <= 0) throw new SpokenError(() => t.app.downloadIsNotGenuine);
        rmSync(folder, { recursive: true, force: true });
        const place = join(folder, release.version);
        mkdirSync(place, { recursive: true, mode: 0o700 });
        try {
            const sums = await (await this.ask(release.sums, signal)).text();
            const expected = sums.split('\n').map((line) => /^([0-9a-f]{64}) {2}(.+)$/.exec(line.trim())).find((match) => match?.[2] === release.file)?.[1];
            const archive = join(folder, release.file);
            if (!expected || (await this.save(release.zip, archive, onProgress, signal)) !== expected) throw new SpokenError(() => t.app.downloadIsIncomplete);
            await run('/usr/bin/ditto', ['-x', '-k', archive, place], { timeout: 120_000 });
            rmSync(archive, { force: true });
            const app = join(place, `${APP_NAME}.app`);
            if (!existsSync(app) || readdirSync(place).filter((name) => !name.startsWith('.') && name !== '__MACOSX').length !== 1) throw new SpokenError(() => t.app.downloadIsNotGenuine);
            await check(app, release.version);
            return app;
        } catch (error) {
            rmSync(folder, { recursive: true, force: true });
            throw error;
        }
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
