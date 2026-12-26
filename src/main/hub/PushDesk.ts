import type { PushProject, PushResult, PushWish } from '../../shared/push.ts';
import type { Snapshot } from '../../shared/types.ts';
import { pushBranches, readPushPlan } from '../projects/push.ts';
import { t } from '../../texts/index.ts';

interface PushDeskAccess {
    state: () => Snapshot;
    refresh: () => Promise<void>;
}

/** “Push unpushed work”: pushing only works from here and only on a click, Claude has no tool for it. */
export class PushDesk {
    private readonly access: PushDeskAccess;

    constructor(access: PushDeskAccess) {
        this.access = access;
    }

    plan(): Promise<PushProject[]> {
        return readPushPlan(this.access.state().projects, this.context);
    }

    async push(path: string, wishes: PushWish[]): Promise<PushResult[]> {
        const project = this.access.state().projects.find((entry) => entry.path === path && !entry.worktreeOf);
        if (!project) throw new Error(t.sessions.thisProjectNoLongerExists);
        try {
            return await pushBranches(project, wishes, this.context);
        } finally {
            void this.access.refresh().catch(() => undefined);
        }
    }

    private get context() {
        const { github, settings } = this.access.state();
        return { rules: settings.pushRules, writable: github.updatedAt > 0 ? github.own : [] };
    }
}
