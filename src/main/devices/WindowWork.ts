import type { SharedRepo, SharedService, WindowInfo } from '../../shared/devices.ts';
import type { ClaudeStatus, CommitList, DiffOverview, DiffScope, OpenTerminal, Service, Snapshot, StepDetail } from '../../shared/types.ts';
import { isLocalPage } from '../../shared/local-page.ts';
import { splitServices } from '../../shared/scope.ts';
import type { ImageSide } from '../../shared/diff-image.ts';
import { hashOf } from '../lib/hash.ts';
import type { Picture, readPicture } from '../projects/diff-image.ts';
import type { SessionWork } from '../claude/session-work.ts';
import { textOf, type Fields } from '../lib/fields.ts';
import type { Devices } from './Devices.ts';
import type { Link } from './Link.ts';

const MOST_REPOS = 20;
const MOST_SERVICES = 50;
const MOST_PAGES = 20;
const MOST_FILES = 2000;
const MOST_COMMITS = 1000;
/** In bytes as they are sent, well below what fits into one message. */
const LONGEST_TEXT = 800_000;
export const PICTURE_PART = 500_000;
/** Of a picture for another device. On this computer more is allowed. */
export const MOST_PICTURE = 10_000_000;
const KEPT_PICTURES = 4;
const SCOPE = /^(?:session|working|unpushed|commit|commit:[0-9a-f]{40,64})$/;

const isScope = (value: string): value is DiffScope => SCOPE.test(value);
const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/** The beginning of a text that still fits, cut between two lines. */
export function fitting(text: string, most = LONGEST_TEXT): { text: string; isCut: boolean } {
    if (text.length < most / 6 || sizeOf(text) <= most) return { text, isCut: false };
    let [from, to] = [0, Math.min(text.length, most)];
    while (from < to) {
        const middle = Math.ceil((from + to) / 2);
        if (sizeOf(text.slice(0, middle)) <= most) from = middle;
        else to = middle - 1;
    }
    const line = text.lastIndexOf('\n', from);
    return { text: text.slice(0, line > 0 ? line : from), isCut: true };
}

/** As many of the first entries as fit. */
function fittingList<T>(list: T[], most: number): T[] {
    let size = 0;
    const end = list.slice(0, most).findIndex((entry) => (size += sizeOf(entry) + 1) > LONGEST_TEXT);
    return list.slice(0, end < 0 ? most : end);
}

export interface WindowWorkAccess {
    state: () => Pick<Snapshot, 'sessions' | 'projects' | 'statuses' | 'services' | 'shells' | 'pages'> & { settings: Pick<Snapshot['settings'], 'workspace'> };
    /** The window if this device may use it, checked anew for every question. */
    windowFor: (link: Link, window: string) => OpenTerminal | undefined;
    isRepo: (path: string) => boolean;
    work: (sessionId: string) => Promise<SessionWork | null>;
    diff: (repo: string, scope: DiffScope, work?: SessionWork) => Promise<DiffOverview>;
    patch: (repo: string, scope: DiffScope, path: string, work?: SessionWork) => Promise<string>;
    picture: (repo: string, scope: DiffScope, path: string, side: ImageSide, work?: SessionWork) => ReturnType<typeof readPicture>;
    commits: (repo: string, amount: number) => Promise<CommitList>;
    step: (sessionId: string, stepId: string) => Promise<StepDetail | null>;
}

/** What Claude has done in a window of this computer, for a device that may operate it. Only to look at, only the repos of that session. */
export class WindowWork {
    private readonly access: WindowWorkAccess;
    private readonly pictures = new Map<string, Picture>();

    constructor(devices: Devices, access: WindowWorkAccess) {
        this.access = access;
        devices.add({
            actions: {
                'window-info': (link, body) => ({ ...this.info(this.windowOf(link, body)) }),
                'window-diff': async (link, body) => {
                    const { repo, scope, work } = await this.compared(link, body);
                    const overview = await access.diff(repo, scope, work);
                    const files = fittingList(overview.files, MOST_FILES);
                    return { ...overview, files, isCut: files.length < overview.files.length };
                },
                'window-patch': async (link, body) => {
                    const { repo, scope, work } = await this.compared(link, body);
                    return fitting(await access.patch(repo, scope, textOf(body.path), work));
                },
                'window-image': (link, body) => this.image(link, body),
                'window-commits': async (link, body) => {
                    const list = await access.commits(this.repoOf(this.windowOf(link, body), body), Math.min(MOST_COMMITS, Number(body.amount) || 1));
                    return { ...list, commits: fittingList(list.commits, MOST_COMMITS) };
                },
                'window-step': async (link, body) => {
                    const { sessionId = '' } = this.windowOf(link, body);
                    const step = await access.step(sessionId, textOf(body.step));
                    const half = LONGEST_TEXT / 2;
                    return { input: fitting(step?.input ?? '', half).text, output: fitting(step?.output ?? '', half).text };
                },
            },
        });
    }

    /** In parts, because a picture is larger than a message. What was read for the first part is kept for the others. */
    private async image(link: Link, body: Fields): Promise<Fields> {
        const { repo, scope, work } = await this.compared(link, body);
        const [path, side, from] = [textOf(body.path), body.side === 'before' ? 'before' : 'after', Math.max(0, Math.trunc(Number(body.from)) || 0)] as const;
        const key = JSON.stringify([link.id, repo, scope, path, side]);
        const last = this.pictures.get(key);
        const found = from > 0 && last ? last : await this.access.picture(repo, scope, path, side, work);
        this.pictures.delete(key);
        if (!found) return { isMissing: true };
        if ('reason' in found) return { ...found };
        if (found.data.length > MOST_PICTURE) return { reason: 'large', size: found.data.length };
        if (from + PICTURE_PART < found.data.length) {
            this.pictures.set(key, found);
            const oldest = this.pictures.keys().next().value;
            if (this.pictures.size > KEPT_PICTURES && oldest !== undefined) this.pictures.delete(oldest);
        }
        return { type: found.type, size: found.data.length, hash: hashOf(found.data), data: found.data.subarray(from, from + PICTURE_PART).toString('base64') };
    }

    private windowOf(link: Link, body: Fields): OpenTerminal {
        const window = this.access.windowFor(link, textOf(body.window));
        if (!window) throw new Error('gone');
        return window;
    }

    /** The same as in the window on this computer, see `useWorkspace`. */
    private reposOf({ sessionId, project, cwd }: OpenTerminal): string[] {
        const worked = this.access.state().sessions.find((session) => session.id === sessionId)?.repos;
        return [...new Set([...(project ? [project] : []), ...(worked ?? [cwd])])].filter((path) => this.access.isRepo(path)).slice(0, MOST_REPOS);
    }

    private repoOf(window: OpenTerminal, body: Fields): string {
        const repo = this.reposOf(window).find((path) => path === body.repo);
        if (!repo) throw new Error('unknown repo');
        return repo;
    }

    private async compared(link: Link, body: Fields): Promise<{ repo: string; scope: DiffScope; work?: SessionWork }> {
        const window = this.windowOf(link, body);
        const [repo, scope] = [this.repoOf(window, body), textOf(body.scope)];
        if (!isScope(scope)) throw new Error('unknown scope');
        const work = scope === 'session' && window.sessionId ? await this.access.work(window.sessionId) : null;
        return { repo, scope, ...(work ? { work } : {}) };
    }

    private info(window: OpenTerminal): WindowInfo {
        const { projects, statuses } = this.access.state();
        const status: ClaudeStatus | undefined = statuses.find((entry) => entry.sessionId === window.sessionId);
        const repos = this.reposOf(window).map((path): SharedRepo => {
            const project = projects.find((entry) => entry.path === path);
            return { path, name: project?.name ?? '', branch: project?.branch ?? '', changed: project?.changed ?? 0, ahead: project?.ahead ?? 0 };
        });
        const services = this.servicesOf(window).slice(0, MOST_SERVICES).map(({ port, title, repo, isPage }): SharedService => ({ port, title, repo, isPage }));
        const pages = this.access.state().pages.filter(({ terminalId, url }) => terminalId === window.id && isLocalPage(url)).slice(0, MOST_PAGES).map(({ url, title, note, at }) => ({ url, title, note, at }));
        return { repos, services, pages, ...(status ? { status } : {}) };
    }

    /** The same as in the preview on this computer: from the projects of the session or started by it. */
    private servicesOf(window: OpenTerminal): Service[] {
        const { services, shells, settings } = this.access.state();
        return splitServices(services, shells, { repos: this.reposOf(window), workspace: settings.workspace, sessionId: window.sessionId }).own;
    }

    /** Whether a preview on this device may connect to a port here. */
    mayReach(link: Link, windowId: string, port: number): boolean {
        const window = this.access.windowFor(link, windowId);
        return window !== undefined && this.servicesOf(window).some((service) => service.port === port);
    }
}
