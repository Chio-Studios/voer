import { simulatorUrl, type Simulator } from './simulator.ts';
import type { BackgroundShell, Service, ShownPage } from './types.ts';

/** The projects of a session. Every one starts in the start folder, so that only counts if it has no other. */
export function ownRepos(repos: string[], workspace: string): string[] {
    const projects = repos.filter((repo) => repo !== workspace);
    return projects.length > 0 ? projects : repos;
}

interface Owner {
    repos: string[];
    workspace: string;
    sessionId: string | undefined;
}

/** Separates services that belong to a session from those of others: from its projects or started by it. */
export function splitServices(services: Service[], shells: BackgroundShell[], { repos, workspace, sessionId }: Owner): { own: Service[]; other: Service[] } {
    const places = ownRepos(repos, workspace);
    const started = new Set(shells.filter((shell) => shell.sessionId === sessionId).flatMap((shell) => shell.ports));
    const isOwn = (service: Service) => places.includes(service.repo) || started.has(service.port);
    return { own: services.filter(isOwn), other: services.filter((service) => !isOwn(service)) };
}

/** The simulator for a window if none is named: first its own, then a free one, never that of another session. */
export function pickSimulator(running: Simulator[], pages: Pick<ShownPage, 'terminalId' | 'url'>[], terminalId: string): Simulator | undefined {
    const isShownBy = (simulator: Simulator, isOwn: boolean) => pages.some((page) => page.url === simulatorUrl(simulator.udid) && (page.terminalId === terminalId) === isOwn);
    return running.find((entry) => isShownBy(entry, true)) ?? running.find((entry) => !isShownBy(entry, false));
}
