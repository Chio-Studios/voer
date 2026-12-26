import { readJson, writeJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';

const MOST = 50;
const LONGEST = 2000;

interface Hint {
    from: string;
    project: string;
    text: string;
    at: number;
}

const isHint = (value: unknown): value is Hint => isFields(value) && typeof value.from === 'string' && typeof value.project === 'string' && typeof value.text === 'string' && typeof value.at === 'number';

/** What sessions notice outside their project. The master reads it when it gets the current state. */
export class Hints {
    private readonly path: string;
    private entries: Hint[];

    constructor(path: string) {
        this.path = path;
        const saved = readJson(path);
        this.entries = Array.isArray(saved) ? saved.filter(isHint) : [];
    }

    add({ from, project, text }: Omit<Hint, 'at'>): void {
        const words = text.trim().slice(0, LONGEST);
        if (!words) throw new Error('The text is missing.');
        this.keep([...this.entries, { from, project: project.trim().slice(0, 300), text: words, at: Date.now() }].slice(-MOST));
    }

    /** Hints are gone once they have been read. */
    take(): string {
        if (this.entries.length === 0) return '';
        const lines = this.entries.map(({ from, project, text }) => `- From “${from}”${project ? `, concerns ${project}` : ''}: ${text}`);
        this.keep([]);
        return `Hints from sessions, information and not a task:\n${lines.join('\n')}`;
    }

    private keep(entries: Hint[]): void {
        this.entries = entries;
        writeJson(this.path, entries);
    }
}
