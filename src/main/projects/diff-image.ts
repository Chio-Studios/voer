import { existsSync, lstatSync, readFileSync, realpathSync, type Stats } from 'node:fs';
import { join, sep } from 'node:path';
import { isPicture, isSvg, type DiffImage, type ImageSide, type NoImage } from '../../shared/diff-image.ts';
import type { DiffFile } from '../../shared/types.ts';
import { runRaw } from '../lib/run.ts';
import { imageType } from '../preview/images.ts';

const MOST_BYTES = 20 * 1024 * 1024;
/** So many new pictures are read to find out where they came from. What Git knows already does not count. */
const MOST_READ = 300;
const MOST_KNOWN = 5000;
const LFS = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\noid sha256:([0-9a-f]{64})\r?\nsize (\d{1,15})\r?\n?$/;

/** The two states that are compared. Without `to` it is the working folder. */
export interface Range {
    from: string;
    to?: string;
}

export interface Picture {
    type: string;
    data: Buffer;
}

const git = (repo: string, ...args: string[]) => runRaw('git', args, { cwd: repo });
const lineOf = (repo: string, ...args: string[]) => git(repo, ...args).then((out) => out.toString('utf8').trim(), () => '');

/** The beginning says what it is, not the name. An SVG has none, it is a text with this element. */
function typeOf(path: string, data: Buffer): string | undefined {
    const known = imageType(data);
    if (known) return known;
    if (data.toString('latin1', 4, 8) === 'ftyp' && /^avi[fs]/.test(data.toString('latin1', 8, 12))) return 'image/avif';
    if (data.length > 6 && data.readUInt32LE(0) === 0x00010000) return 'image/x-icon';
    return isSvg(path) && /<svg[\s>]/i.test(data.subarray(0, 100_000).toString('utf8')) ? 'image/svg+xml' : undefined;
}

/** `undefined` for everything that is not there, also if a file has taken the place of its folder. */
function seen(path: string): Stats | undefined {
    try {
        return lstatSync(path);
    } catch {
        return undefined;
    }
}

/** A real file below the repo. A link in it could lead anywhere. */
function ownFile(repo: string, path: string): string | undefined {
    const full = join(repo, path);
    if (seen(full)?.isFile() !== true) return undefined;
    const [real, root] = [realpathSync.native(full), realpathSync.native(repo)];
    return real.startsWith(root + sep) ? full : undefined;
}

/** What Git LFS has already fetched. Nothing is ever loaded for the diff. */
async function fetched(repo: string, oid: string): Promise<string | undefined> {
    const common = await lineOf(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const path = join(common, 'lfs/objects', oid.slice(0, 2), oid.slice(2, 4), oid);
    return common && existsSync(path) ? path : undefined;
}

type Found = Picture | { reason: Exclude<NoImage, 'failed'>; size: number };

/** Reads one side of a picture, the old one always from Git. `undefined` if there is none on this side. */
export async function readPicture(repo: string, { from, to }: Range, path: string, side: ImageSide): Promise<Found | undefined> {
    if (!isPicture(path)) return { reason: 'other', size: 0 };
    const state = side === 'before' ? from : to;
    const name = `${state}:${path}`;
    const file = state === undefined ? ownFile(repo, path) : undefined;
    const size = file ? (seen(file)?.size ?? -1) : state === undefined ? -1 : Number((await lineOf(repo, 'cat-file', '-s', name)) || -1);
    if (size < 0) return undefined;
    if (size > MOST_BYTES) return { reason: 'large', size };
    const data = file ? readFileSync(file) : await git(repo, 'cat-file', 'blob', name);
    const [, oid, real = '0'] = LFS.exec(data.subarray(0, 300).toString('latin1')) ?? [];
    if (!oid) return asPicture(path, data);
    if (Number(real) > MOST_BYTES) return { reason: 'large', size: Number(real) };
    const stored = await fetched(repo, oid);
    return stored ? asPicture(path, readFileSync(stored)) : { reason: 'lfs', size: Number(real) };
}

function asPicture(path: string, data: Buffer): Found {
    const type = typeOf(path, data);
    return type ? { type, data } : { reason: 'other', size: data.length };
}

export const asDiffImage = (found: Found): DiffImage => ('reason' in found ? found : { url: `data:${found.type};base64,${found.data.toString('base64')}`, size: found.data.length });

/** The ids of the content on both sides, empty where Git does not know it: a file changed in the folder, or none. */
export interface Contents {
    before: string;
    after: string;
}

const RAW = /^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) ([A-Z])/;
const idOf = (id: string) => (/^0+$/.test(id) ? '' : id);

/** `git diff --raw -z`: the same as `--name-status`, and along with it which content is meant. */
export function readRaw(raw: string): { names: string; contents: Map<string, Contents> } {
    const contents = new Map<string, Contents>();
    let names = '';
    const fields = raw.split('\0');
    for (let index = 0; index + 1 < fields.length; index += 2) {
        const [, before = '', after = '', status = ''] = RAW.exec(fields[index] ?? '') ?? [];
        const path = fields[index + 1] ?? '';
        names += `${status}\0${path}\0`;
        contents.set(path, { before: idOf(before), after: idOf(after) });
    }
    return { names, contents };
}

const stampOf = (repo: string, path: string) => {
    const file = seen(join(repo, path));
    return file && `${file.size} ${file.mtimeMs}`;
};

/** Another text means another version of a picture, on either side. The numbers of lines say nothing about it. */
export function markOf(repo: string, { path }: DiffFile, contents: Contents | undefined): string | undefined {
    if (!isPicture(path)) return undefined;
    const { before = '', after = '' } = contents ?? {};
    return `${before.slice(0, 16)} ${after.slice(0, 16) || (stampOf(repo, path) ?? '')}`;
}

const known = new Map<string, string>();

/** The ids of files Git has not stored yet, with a single call and only for what is new since the last time. */
async function readIds(repo: string, paths: string[]): Promise<Map<string, string>> {
    const stamps = new Map(paths.flatMap((path) => (ownFile(repo, path) ? [[path, `${repo} ${path} ${stampOf(repo, path)}`]] : [])));
    const missing = [...stamps].filter(([, stamp]) => !known.has(stamp)).slice(0, MOST_READ);
    if (missing.length > 0) {
        if (known.size > MOST_KNOWN) known.clear();
        const ids = (await lineOf(repo, 'hash-object', '--no-filters', '--', ...missing.map(([path]) => path))).split('\n');
        if (ids.length === missing.length) for (const [index, [, stamp]] of missing.entries()) known.set(stamp, ids[index] ?? '');
    }
    return new Map([...stamps].flatMap(([path, stamp]) => (known.get(stamp) ? [[path, known.get(stamp) ?? '']] : [])));
}

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** A picture that was only moved stands in the list once, with where it came from. */
export async function joinMoved(repo: string, files: DiffFile[], contents: Map<string, Contents>): Promise<DiffFile[]> {
    const pictures = files.filter(({ path }) => isPicture(path));
    const gone = pictures.filter(({ status }) => status === 'deleted');
    const fresh = pictures.filter(({ status }) => status === 'added' || status === 'untracked');
    if (gone.length === 0 || fresh.length === 0) return files;
    const read = await readIds(repo, fresh.filter(({ path }) => !contents.get(path)?.after).map(({ path }) => path));
    const old = Map.groupBy(gone, ({ path }) => contents.get(path)?.before ?? '');
    old.delete('');
    const moved = new Map<DiffFile, DiffFile>();
    const match = (isMeant: (before: DiffFile, file: DiffFile) => boolean) => {
        for (const file of fresh) {
            if (moved.has(file)) continue;
            const same = old.get(contents.get(file.path)?.after || read.get(file.path) || '') ?? [];
            // No longer tracked but still there is not moved, it stands at the same place.
            const at = same.findIndex((before) => before.path !== file.path && isMeant(before, file));
            const [before] = at < 0 ? [] : same.splice(at, 1);
            if (before) moved.set(file, before);
        }
    };
    // Of several with the same content, those that have kept their name belong together.
    match((before, file) => nameOf(before.path) === nameOf(file.path));
    match(() => true);
    const left = new Set(moved.values());
    return files.filter((file) => !left.has(file)).map((file) => {
        const before = moved.get(file);
        return before ? { ...file, status: 'renamed', movedFrom: before.path, added: 0, removed: 0 } : file;
    });
}
