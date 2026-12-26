import { randomUUID } from 'node:crypto';
import { imagesUrl } from '../../shared/images.ts';
import { pickSimulator, splitServices } from '../../shared/scope.ts';
import { simulatorUrl, type Simulator } from '../../shared/simulator.ts';
import type { OpenTerminal, Settings, ShownPage } from '../../shared/types.ts';
import { checkImages, readImage } from '../preview/images.ts';
import { projectName } from '../projects/git.ts';
import type { SnapshotStore } from './SnapshotStore.ts';
import { t } from '../../texts/index.ts';

interface PreviewPagesDeps {
    settings: () => Settings;
    terminals: () => OpenTerminal[];
    expectPage: (terminalId: string, url: string) => void;
    onPage: (page: ShownPage) => void;
    /** Is someone currently looking at a session other than this window's? */
    isElsewhere: (terminalId: string) => boolean;
    openPanel: () => void;
}

/** What Claude shows in the preview per window, and what it learns about running services and simulators. */
export class PreviewPages {
    private readonly store: SnapshotStore;
    private readonly deps: PreviewPagesDeps;

    constructor(store: SnapshotStore, deps: PreviewPagesDeps) {
        this.store = store;
        this.deps = deps;
    }

    showSimulator(terminalId: string, name: string, note: string): string {
        const running = this.store.current.simulators.filter((entry) => entry.state === 'on');
        const simulator = name ? running.find((entry) => entry.udid === name || entry.name.toLowerCase() === name.toLowerCase()) : this.ownSimulator(terminalId, running);
        if (!simulator) throw new Error(`No matching simulator is running. Start it with “xcrun simctl boot”. Known ones: ${this.store.current.simulators.map((entry) => entry.name).join(', ') || 'none'}.`);
        return this.addPage(terminalId, { url: simulatorUrl(simulator.udid), title: simulator.name, note });
    }

    /** Titles of the other sessions currently showing this simulator. */
    private usersOf({ udid }: Simulator, terminalId: string): string[] {
        const others = this.store.current.pages.filter((page) => page.terminalId !== terminalId && page.url === simulatorUrl(udid));
        return others.map((page) => {
            const terminal = this.store.current.terminals.find((entry) => entry.id === page.terminalId);
            return this.store.current.sessions.find((session) => session.id === terminal?.sessionId)?.title ?? terminal?.title ?? 'another session';
        });
    }

    private ownSimulator(terminalId: string, running: Simulator[]): Simulator | undefined {
        const found = pickSimulator(running, this.store.current.pages, terminalId);
        if (!found && running[0]) throw new Error(`Another session is showing these simulators right now: ${running.map((entry) => `${entry.name} (${this.usersOf(entry, terminalId).join(', ')})`).join(', ')}. Start your own, or name it with name if you really mean this one.`);
        return found;
    }

    hide(terminalId: string, url: string): void {
        this.store.publish({ pages: this.store.current.pages.filter((page) => page.terminalId !== terminalId || page.url !== url) });
    }

    /** `isWanted`: the person clicked it themselves. */
    show(terminalId: string, { url, title, note }: Pick<ShownPage, 'url' | 'title' | 'note'>, isWanted = false): string {
        if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) throw new Error('This is not a web address. Expected is for example http://localhost:3000/pricing.');
        const { href, host } = new URL(url);
        this.deps.expectPage(terminalId, href);
        return this.addPage(terminalId, { url: href, title: title || host, note }, isWanted);
    }

    async showImages(terminalId: string, { title, note, images, isChoice }: { title: string; note: string; images: unknown; isChoice: boolean }): Promise<string> {
        const checked = await checkImages(images);
        const place = this.addPage(terminalId, { url: imagesUrl(randomUUID()), title: title || t.sessions.images, note, images: checked, isChoice: isChoice && checked.length > 1 });
        if (this.isHidden(terminalId)) return place;
        if (checked.length === 1) return 'The image is now in the preview.';
        return isChoice ? `${checked.length} variants are now in the preview. End your turn, the choice comes as a message.` : `${checked.length} images are now in the preview.`;
    }

    readImage(terminalId: string, url: string, index: number): Promise<string> {
        const image = this.store.current.pages.find((page) => page.terminalId === terminalId && page.url === url)?.images?.[index];
        if (!image) throw new Error(t.sessions.thisImageNoLongerExists);
        return readImage(image.path);
    }

    explainMissing(terminalId: string): string {
        const { panels, detached } = this.deps.settings();
        if (detached.includes('preview')) return 'The preview is in its own window and shows another session there right now. Ask the person to bring your session to the front.';
        if (!panels.preview) return 'The preview is hidden. Ask the person to show it in the bar at the bottom.';
        return this.store.current.pages.some((page) => page.terminalId === terminalId) ? 'The preview is not ready yet. Try again in a moment.' : 'There is no page in the preview yet. Show one first with show_preview.';
    }

    /** The master has its own preview, a detached window is always visible. */
    private isHidden(terminalId: string): boolean {
        const { panels, detached } = this.deps.settings();
        const isMaster = this.deps.terminals().some((entry) => entry.id === terminalId && entry.role === 'master');
        return !isMaster && !panels.preview && !detached.includes('preview');
    }

    private addPage(terminalId: string, content: Omit<ShownPage, 'terminalId' | 'at'>, isWanted = false): string {
        const page: ShownPage = { terminalId, ...content, at: Date.now() };
        const others = this.store.current.pages.filter((entry) => entry.terminalId !== terminalId || entry.url !== page.url);
        this.store.publish({ pages: [page, ...others].slice(0, 60) });
        this.deps.onPage(page);
        // The setting applies to all sessions, whoever is looking at another one should not be disturbed.
        if (this.isHidden(terminalId) && (isWanted || !this.deps.isElsewhere(terminalId))) this.deps.openPanel();
        if (this.isHidden(terminalId)) return `“${page.title}” is NOT visible: The preview is hidden, and the person is looking at another session right now. The page is ready. Tell the person to show the preview in your session, in the bar at the bottom.`;
        return `“${page.title}” is now in the preview.`;
    }

    describeOpen(terminalId: string): string {
        const terminal = this.deps.terminals().find((entry) => entry.id === terminalId);
        const sessionId = terminal?.sessionId;
        const { services, sessions, simulators } = this.store.current;
        const isMaster = terminal?.role === 'master';
        const repos = [...new Set([...(terminal?.project ? [terminal.project] : []), ...(sessions.find((session) => session.id === sessionId)?.repos ?? [])])];
        const { own, other } = isMaster ? { own: services, other: [] } : splitServices(services, this.store.current.shells, { repos, workspace: this.deps.settings().workspace, sessionId });
        const lines = own.map((service) => `- http://localhost:${service.port}/ ${service.isPage ? `page “${service.title}”` : 'without a page (API)'}, project ${projectName(service.repo).name}, ${service.repo}`);
        const foreign = [...Map.groupBy(other, (service) => projectName(service.repo).name)].map(([name, entries]) => `- ${name}: ${entries.map(({ port }) => port).join(', ')}`);
        const shells = this.store.current.shells.filter((shell) => shell.sessionId === sessionId).map((shell) => `- ${shell.label}${shell.ports.length ? `, port ${shell.ports.join(', ')}` : ''}, process ${shell.pid}`);
        const pages = this.store.current.pages.filter((page) => page.terminalId === terminalId).map((page) => `- ${page.title}: ${page.images ? page.images.map((image) => image.path).join(', ') : page.url}`);
        const devices = simulators.filter((entry) => entry.state === 'on').map((entry) => {
            const users = this.usersOf(entry, terminalId);
            return `- ${entry.name}, ${entry.system}, ${entry.udid}${users.length > 0 ? `, currently shown by “${users.join('”, “')}”` : ''}`;
        });
        const block = (title: string, entries: string[]) => `${title}:\n${entries.join('\n') || '- nothing'}`;
        return [
            block(isMaster ? 'Running services' : 'Running services of your projects', lines),
            ...(foreign.length > 0 ? [block("Ports of other projects (taken, they don't belong to your session: don't show, use or stop them)", foreign)] : []),
            block('Background shells of this session', shells),
            block('In the preview', pages),
            block('Running simulators', devices),
        ].join('\n\n');
    }
}
