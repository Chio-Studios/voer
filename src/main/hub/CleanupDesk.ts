import type { Snapshot } from '../../shared/types.ts';
import type { CleanupItem } from '../../shared/system.ts';
import { Cleanup } from '../system/cleanup.ts';

/** “Free up space” without clearing away anybody's work. */
export class CleanupDesk {
    private readonly cleanup: Cleanup;
    private readonly state: () => Snapshot;

    constructor(home: string, state: () => Snapshot) {
        this.cleanup = new Cleanup(home);
        this.state = state;
    }

    /** A server is running here or an open session has worked on it. */
    isActive(repo: string): boolean {
        const { sessions, services } = this.state();
        return services.some((service) => service.isDev && service.repo === repo) || sessions.some((session) => session.state !== 'ended' && session.repos.includes(repo));
    }

    find(): Promise<CleanupItem[]> {
        const { sessions, projects, settings } = this.state();
        const usedAt = (repo: string) => Math.max(0, ...sessions.filter((session) => session.repos.includes(repo)).map((session) => session.updatedAt));
        return this.cleanup.search({ projects: projects.filter((project) => project.path !== settings.workspace), usedAt, isActive: (repo) => this.isActive(repo) });
    }

    remove(id: string): Promise<number> {
        return this.cleanup.remove(id, (repo) => this.isActive(repo), this.state().projects);
    }
}
