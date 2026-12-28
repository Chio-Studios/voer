import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { isPicture, isSvg, type DiffImage, type ImageSide } from '../../shared/diff-image.ts';
import type { DiffFile } from '../../shared/types.ts';
import { runRaw } from '../lib/run.ts';
import { imageType } from '../preview/images.ts';

const MOST_BYTES = 20 * 1024 * 1024;
/** More than this many moved pictures are not matched, every one of them has to be read. */
const MOST_MOVED = 60;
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

/** A real file below the repo. A link in it could lead anywhere. */
function ownFile(repo: string, path: string): string | undefined {
    const full = join(repo, path);
    if (lstatSync(full, { throwIfNoEntry: false })?.isFile() !== true) return undefined;
    const [real, root] = [realpathSync.native(full), realpathSync.native(repo)];
    return real.startsWith(root + sep) ? full : undefined;
}

/** What Git LFS has already fetched. Nothing is ever loaded for the diff. */
async function fetched(repo: string, oid: string): Promise<string | undefined> {
    const common = await lineOf(repo, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    const path = join(common, 'lfs/objects', oid.slice(0, 2), oid.slice(2, 4), oid);
    return common && existsSync(path) ? path : undefined;
}

type Found = Picture | { reason: 'lfs' | 'large' | 'other'; size: number };

/** Reads one side of a picture, the old one always from Git. `undefined` if there is none on this side. */
export async function readPicture(repo: string, { from, to }: Range, path: string, side: ImageSide): Promise<Found | undefined> {
    if (!isPicture(path)) return { reason: 'other', size: 0 };
    const state = side === 'before' ? from : to;
    const name = `${state}:${path}`;
    const file = state === undefined ? ownFile(repo, path) : undefined;
    const size = file ? lstatSync(file).size : state === undefined ? -1 : Number((await lineOf(repo, 'cat-file', '-s', name)) || -1);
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

/** The id of the content, to recognize the same picture under another name. */
async function contentOf(repo: string, state: string | undefined, path: string): Promise<string> {
    if (state !== undefined) return lineOf(repo, 'rev-parse', '--verify', '--quiet', `${state}:${path}`);
    const file = ownFile(repo, path);
    return file && lstatSync(file).size <= MOST_BYTES ? lineOf(repo, 'hash-object', '--no-filters', '--', file) : '';
}

/** A picture that was only moved stands in the list once, with where it came from. */
export async function joinMoved(repo: string, { from, to }: Range, files: DiffFile[]): Promise<DiffFile[]> {
    const pictures = files.filter(({ path }) => isPicture(path));
    const gone = pictures.filter(({ status }) => status === 'deleted');
    const fresh = pictures.filter(({ status }) => status === 'added' || status === 'untracked');
    if (gone.length === 0 || fresh.length === 0 || gone.length + fresh.length > MOST_MOVED) return files;
    const old = new Map<string, DiffFile>();
    for (const file of gone) old.set(await contentOf(repo, from, file.path), file);
    old.delete('');
    const moved = new Map<DiffFile, DiffFile>();
    for (const file of fresh) {
        const id = await contentOf(repo, to, file.path);
        const before = old.get(id);
        if (!before) continue;
        moved.set(file, before);
        old.delete(id);
    }
    const left = new Set(moved.values());
    return files.filter((file) => !left.has(file)).map((file) => {
        const before = moved.get(file);
        return before ? { ...file, status: 'renamed', movedFrom: before.path, added: 0, removed: 0 } : file;
    });
}

/** Changes with every new version in the working folder. The numbers of lines say nothing about a picture. */
export function markOf(repo: string, { path }: DiffFile): string | undefined {
    const seen = isPicture(path) ? lstatSync(join(repo, path), { throwIfNoEntry: false }) : undefined;
    return seen && `${seen.size} ${Math.round(seen.mtimeMs)}`;
}
