import { join } from 'node:path';
import { shell } from 'electron';
import { askShortcut, hasShortcut, SHORTCUT, signedShortcut } from './focus-shortcut.ts';
import { MacFocus } from './mac-focus.ts';
import { t } from '../../texts/index.ts';

const OFF_WITHIN = 8000;

/** Connects the app's focus time with the shortcut that switches the macOS focus. */
export class FocusSession {
    private readonly folder: string;
    private readonly focus: MacFocus;
    private isReleased = false;

    constructor(folder: string) {
        this.folder = folder;
        this.focus = new MacFocus(join(folder, 'on.json'), async (word) => {
            if (!(await hasShortcut())) throw new Error(t.app.theShortcutIsMissing(SHORTCUT));
            return askShortcut(word, folder);
        });
    }

    get needsRelease(): boolean {
        return this.focus.isBusyOrHeld && !this.isReleased;
    }

    want(isOn: boolean): Promise<void> {
        return this.focus.want(isOn);
    }

    async addShortcut(): Promise<void> {
        const problem = await shell.openPath(await signedShortcut(this.folder));
        if (problem) throw new Error(problem);
    }

    /** Turn off our own focus before quitting. If that does not work in time, the next start catches up. */
    async release(): Promise<void> {
        await Promise.race([this.focus.want(false).catch(() => undefined), new Promise((done) => setTimeout(done, OFF_WITHIN))]);
        this.isReleased = true;
    }
}
