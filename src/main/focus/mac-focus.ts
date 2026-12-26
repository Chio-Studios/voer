import type { FocusWord } from './focus-shortcut.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { t } from '../../texts/index.ts';

/** Switches the macOS focus along with focus time. Only what the app turned on itself gets turned off. */
export class MacFocus {
    private readonly path: string;
    private readonly ask: (word: FocusWord) => Promise<string>;
    /** Name of the focus the app turned on, empty if none. Also in the file, in case the app crashes. */
    private held: string;
    /** Left over from an earlier start, maybe long out of date. */
    private isOld: boolean;
    private pending = 0;
    private queue: Promise<unknown> = Promise.resolve();

    constructor(path: string, ask: (word: FocusWord) => Promise<string>) {
        this.path = path;
        this.ask = ask;
        const saved = readJson(path);
        this.held = typeof saved === 'string' ? saved : '';
        this.isOld = this.held !== '';
    }

    private get isHeld(): boolean {
        return this.held !== '';
    }

    /** There is still something to turn off when quitting, or turning on is still in progress. */
    get isBusyOrHeld(): boolean {
        return this.isHeld || this.pending > 0;
    }

    /** One after the other, because start and cancel can come in quick succession. */
    want(isOn: boolean): Promise<void> {
        this.pending++;
        const work = () => (isOn ? this.turnOn() : this.turnOff()).finally(() => this.pending--);
        const result = this.queue.then(work, work);
        this.queue = result.catch(() => undefined);
        return result;
    }

    private async turnOn(): Promise<void> {
        if (this.isHeld && !this.isOld) return;
        const now = await this.ask('state');
        const isStillOurs = this.isHeld && now === this.held;
        this.isOld = false;
        if (isStillOurs) return;
        this.keep('');
        // The app does not touch a focus that the person turned on themselves.
        if (now) return;
        const name = await this.ask('on');
        if (!name) throw new Error(t.app.theMacosFocusCould);
        this.keep(name);
    }

    private async turnOff(): Promise<void> {
        if (!this.isHeld) return;
        if ((await this.ask('state')) === this.held) await this.ask('off');
        this.isOld = false;
        this.keep('');
    }

    private keep(name: string): void {
        if (name === this.held) return;
        this.held = name;
        writeJson(this.path, name);
    }
}
