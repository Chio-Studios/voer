const MOST = 400_000;
/** An address behind a link can be long, anything beyond that is not one sequence. */
const LONGEST_SEQUENCE = 2000;
const WHOLE = /^\x1b(?:\[[\d;:?<=>]*[ -/]*[@-~]|[\]P_][\s\S]*?(?:\x07|\x1b\\)|[^[\]P_])/;
const MODE = /\x1b\[\?([\d;]+)([hl])/g;
/** Only holds back drawing for a moment. Set again without its end, the screen would stand still. */
const PASSING = '2026';

type Modes = Map<string, boolean>;

function noteModes(modes: Modes, text: string): Modes {
    for (const [, names = '', how] of text.matchAll(MODE)) for (const name of names.split(';')) if (name !== PASSING) modes.set(name, how === 'h');
    return modes;
}

/** Moves a cut to the front of a sequence it would tear apart. */
function safeCut(text: string, at: number): number {
    const start = text.lastIndexOf('\x1b', at - 1);
    return start >= 0 && at - start < LONGEST_SEQUENCE && !WHOLE.test(text.slice(start, at)) ? start : at;
}

/**
 * The latest output of a terminal. What was switched on in the part that is gone, such as pasting in brackets,
 * is kept, otherwise a pasted line break would be an Enter after drawing everything again.
 */
export class OutputLog {
    private text = '';
    /** Everything that ever came, counted in characters. */
    end = 0;
    private readonly modes: Modes = new Map();
    private readonly most: number;

    constructor(most = MOST) {
        this.most = most;
    }

    get start(): number {
        return this.end - this.text.length;
    }

    add(data: string): void {
        this.text += data;
        this.end += data.length;
        if (this.text.length <= this.most) return;
        const cut = safeCut(this.text, this.text.length - this.most);
        noteModes(this.modes, this.text.slice(0, cut));
        this.text = this.text.slice(cut);
    }

    /** The program has ended, the next one starts on an empty screen. */
    clear(): void {
        this.text = '';
        this.modes.clear();
    }

    tail(length: number): string {
        return this.text.slice(-length);
    }

    slice(from: number, length: number): string {
        const at = from - this.start;
        return this.text.slice(at, at + length);
    }

    /** What an empty terminal needs first, and from where on the output follows. `most`: only so much of the end. */
    replay(most = this.most): { modes: string; from: number } {
        const cut = this.text.length > most ? safeCut(this.text, this.text.length - most) : 0;
        const modes = noteModes(new Map(this.modes), this.text.slice(0, cut));
        return { modes: [...modes].map(([name, isOn]) => `\x1b[?${name}${isOn ? 'h' : 'l'}`).join(''), from: this.start + cut };
    }

    /** Everything for an empty terminal at once. */
    whole(): string {
        return this.text && this.replay().modes + this.text;
    }
}
