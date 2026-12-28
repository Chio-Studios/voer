import { join } from 'node:path';
import type { Requests } from '../../shared/api.ts';
import type { AppRole, Release, UpdateState } from '../../shared/desk.ts';
import type { AppInfo } from './bundle.ts';
import { Downloads } from './downloads.ts';
import { Mails } from './mails.ts';
import { CLAUDE } from './store.ts';
import { DOWNLOADED, Updates } from './updates.ts';

interface DeskOptions {
    app: AppInfo;
    role: AppRole;
    data: string;
    mailCommand: () => string;
    onUpdate: (state: UpdateState) => void;
    /** Another address than GitHub, only for checks. */
    github?: { api: string; files: string };
    /** Another key for the seal of updates, only for checks. */
    keys?: string[];
    mayAsk: () => boolean;
    onRelease: (release: Release) => void;
}

type DeskRequests = 'updateState' | 'buildUpdate' | 'stopBuild' | 'openTest' | 'discardUpdate' | 'applyUpdate' | 'cancelApply' | 'lookForUpdate' | 'downloadUpdate' | 'stopDownload' | 'forgetUpdate' | 'mails';
type Handlers = { [K in DeskRequests]: (...args: Parameters<Requests[K]>) => ReturnType<Requests[K]> | Promise<ReturnType<Requests[K]>> };

/** What the app can do about itself: new version and the overview. */
export function createDesk({ app, role, data, mailCommand, onUpdate, github, keys, mayAsk, onRelease }: DeskOptions): { handlers: Handlers; watch: () => void; stop: () => void } {
    const updates = new Updates({ app, role, version: app.version, data, sessions: join(CLAUDE, 'sessions'), mayAsk, onChange: onUpdate, onRelease, ...(github ? { downloads: new Downloads({ version: app.version, folder: join(data, DOWNLOADED), github, isOnlyLooking: app.source !== '', ...(keys ? { keys } : {}) }) } : {}) });
    const mails = new Mails(mailCommand);
    return {
        handlers: {
            updateState: () => updates.read(),
            buildUpdate: () => updates.build(),
            stopBuild: () => updates.stopBuild(),
            openTest: () => updates.openTest(),
            discardUpdate: () => updates.discard(),
            applyUpdate: (isNow) => updates.apply(isNow === true),
            cancelApply: () => updates.cancelApply(),
            lookForUpdate: () => updates.look(),
            downloadUpdate: () => updates.download(),
            stopDownload: () => updates.stopDownload(),
            forgetUpdate: () => updates.forgetLast(),
            mails: (isForced) => mails.read(isForced === true),
        },
        watch: () => updates.watch(),
        stop: () => updates.stop(),
    };
}
