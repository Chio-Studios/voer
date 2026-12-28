import type { DiffImage, ImageSide, NoImage } from '../../shared/diff-image.ts';
import { limited } from '../../shared/limited.ts';
import { isLocalPage } from '../../shared/local-page.ts';
import type { SharedRepo, SharedService, WindowInfo } from '../../shared/devices.ts';
import type { ClaudeStatus, CommitList, DiffFile, DiffOverview, DiffScope, Limit, ListedCommit, StepDetail } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';
import { isFields, textOf, type Fields } from '../lib/fields.ts';
import type { Devices } from './Devices.ts';
import { amount, line, moment } from './SharedSessions.ts';
import { MOST_PICTURE } from './WindowWork.ts';

const STATUS: DiffFile['status'][] = ['added', 'modified', 'deleted', 'renamed', 'untracked'];
const KINDS: CommitList['kind'][] = ['unpushed', 'pushed', 'alone'];
/** A long diff asks for all its files at once. The other device answers only so much at the same time. */
const PATCHES_AT_ONCE = 6;
/** They are large and come in parts, and typing has to get through in between. */
const PICTURES_AT_ONCE = 2;
const REASONS: NoImage[] = ['lfs', 'large', 'other'];
const PICTURE_TYPE = /^image\/(?:png|jpeg|gif|webp|avif|svg\+xml|x-icon)$/;
const LONGEST_PATH = 4000;
const listOf = (value: unknown) => (Array.isArray(value) ? value.filter(isFields) : []);

function readLimit(value: unknown): Limit | undefined {
    return isFields(value) ? { used: Math.min(100, amount(value.used)), resetsAt: moment(value.resetsAt) } : undefined;
}

function readStatus(value: unknown): ClaudeStatus | undefined {
    if (!isFields(value)) return undefined;
    const [fiveHours, week] = [readLimit(value.fiveHours), readLimit(value.week)];
    return {
        sessionId: line(value.sessionId, 80),
        updatedAt: moment(value.updatedAt),
        model: line(value.model, 80),
        effort: line(value.effort, 40),
        contextUsed: Math.min(100, amount(value.contextUsed)),
        contextTokens: amount(value.contextTokens),
        contextSize: amount(value.contextSize),
        cost: amount(value.cost),
        durationMs: amount(value.durationMs),
        added: amount(value.added),
        removed: amount(value.removed),
        ...(fiveHours ? { fiveHours } : {}),
        ...(week ? { week } : {}),
        ...(isFields(value.cache) ? { cache: { isWarm: value.cache.isWarm === true, expiresAt: moment(value.cache.expiresAt) } } : {}),
    };
}

const readRepo = (entry: Fields): SharedRepo => ({ path: line(entry.path, LONGEST_PATH), name: line(entry.name, 200), branch: line(entry.branch, 200), changed: amount(entry.changed), ahead: amount(entry.ahead) });

const readService = (entry: Fields): SharedService[] => (Number.isInteger(entry.port) && amount(entry.port) > 0 && amount(entry.port) < 65_536 ? [{ port: amount(entry.port), title: line(entry.title, 200), repo: line(entry.repo, LONGEST_PATH), isPage: entry.isPage === true }] : []);

/** Only addresses of the computer itself, everything else opens by itself on no device. */
const readPage = (entry: Fields): WindowInfo['pages'] => (isLocalPage(textOf(entry.url)) ? [{ url: line(entry.url, 2000), title: line(entry.title, 60), note: line(entry.note, 240), at: moment(entry.at) }] : []);

const readFile = (entry: Fields): DiffFile => ({ path: line(entry.path, LONGEST_PATH), status: STATUS.find((known) => known === entry.status) ?? 'modified', added: amount(entry.added), removed: amount(entry.removed), binary: entry.binary === true, ...(textOf(entry.movedFrom) ? { movedFrom: line(entry.movedFrom, LONGEST_PATH) } : {}), ...(textOf(entry.mark) ? { mark: line(entry.mark, 80) } : {}) });

function readCommit(entry: Fields): ListedCommit[] {
    const sha = textOf(entry.sha);
    return /^[0-9a-f]{40,64}$/.test(sha) ? [{ sha, subject: line(entry.subject, 500), author: line(entry.author, 200), at: moment(entry.at), isMerge: entry.isMerge === true }] : [];
}

/** What Claude has done in a window of another device. Nothing about the shape of the answers is certain. */
export class RemoteWork {
    private readonly devices: Devices;
    private readonly inTurn = limited(PATCHES_AT_ONCE);
    private readonly pictureInTurn = limited(PICTURES_AT_ONCE);

    constructor(devices: Devices) {
        this.devices = devices;
    }

    async info(window: string): Promise<WindowInfo> {
        const { repos, status, services, pages } = await this.ask(window, 'window-info');
        const known = readStatus(status);
        return { repos: listOf(repos).map(readRepo).filter(({ path }) => path !== ''), services: listOf(services).slice(0, 50).flatMap(readService), pages: listOf(pages).slice(0, 20).flatMap(readPage), ...(known ? { status: known } : {}) };
    }

    async diff(window: string, repo: string, scope: DiffScope): Promise<DiffOverview> {
        const { title, files, isCut } = await this.ask(window, 'window-diff', { repo, scope });
        return { repo, scope, title: line(title, 500), files: listOf(files).map(readFile), ...(isCut === true ? { isCut } : {}) };
    }

    async patch(window: string, repo: string, scope: DiffScope, path: string): Promise<string> {
        const { text, isCut } = await this.inTurn(() => this.ask(window, 'window-patch', { repo, scope, path }));
        return isCut === true ? `${textOf(text)}\n@@ -0,0 +0,0 @@ ${t.devices.patchCut}` : textOf(text);
    }

    /** One side of a picture. A device with an older version does not know this and gets the same note as for any other file. */
    image(window: string, repo: string, scope: DiffScope, path: string, side: ImageSide): Promise<DiffImage | null> {
        return this.pictureInTurn(async () => {
            const parts: Buffer[] = [];
            for (let [got, first] = [0, '']; ; ) {
                const part = await this.answer(window, 'window-image', { repo, scope, path, side, from: got });
                if (part === 'unknown') return { reason: 'other', size: 0 };
                if (part.isMissing === true) return null;
                const [size, type, hash] = [amount(part.size), textOf(part.type), textOf(part.hash)];
                const reason = REASONS.find((known) => known === part.reason);
                if (reason || !PICTURE_TYPE.test(type)) return { reason: reason ?? 'other', size };
                const data = Buffer.from(textOf(part.data), 'base64');
                first ||= hash;
                // Drawn anew over there in the middle of it, then the parts do not belong together.
                if (data.length === 0 || size > MOST_PICTURE || hash !== first) throw new Error(t.devices.workFailed);
                parts.push(data);
                got += data.length;
                if (got >= size) return { url: `data:${type};base64,${Buffer.concat(parts).toString('base64')}`, size: got };
            }
        });
    }

    async commits(window: string, repo: string, wanted: number): Promise<CommitList> {
        const { kind, commits, total } = await this.ask(window, 'window-commits', { repo, amount: wanted });
        return { kind: KINDS.find((known) => known === kind) ?? 'alone', commits: listOf(commits).flatMap(readCommit), total: amount(total) };
    }

    async step(window: string, step: string): Promise<StepDetail> {
        const { input, output } = await this.ask(window, 'window-step', { step });
        return { input: textOf(input), output: textOf(output) };
    }

    private async ask(key: string, name: string, body: Fields = {}): Promise<Fields> {
        const answer = await this.answer(key, name, body);
        if (answer === 'unknown') throw new Error(t.devices.workFailed);
        return answer;
    }

    /** `unknown`: the version over there does not have this yet. */
    private async answer(key: string, name: string, body: Fields): Promise<Fields | 'unknown'> {
        const cut = key.indexOf('/');
        const link = this.devices.link(key.slice(0, cut));
        if (!link) throw new Error(t.devices.notConnected);
        try {
            return await link.ask(name, { ...body, window: key.slice(cut + 1) });
        } catch (error) {
            if (error instanceof Error && error.message === 'unknown') return 'unknown';
            throw new Error(t.devices.workFailed);
        }
    }
}
