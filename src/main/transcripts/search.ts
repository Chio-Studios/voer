import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SearchHit } from '../../shared/types.ts';

const MAX_HITS = 40;
const PER_SESSION = 2;
const AROUND = 70;
/** Separates messages; the character does not occur within a message. */
const END = '\x1e';

/** All conversations as plain text, one file per session, so that search does not have to read gigabytes. */
export class TextIndex {
    private readonly folder: string;
    private readonly loaded = new Map<string, string>();

    constructor(folder: string) {
        this.folder = folder;
        mkdirSync(folder, { recursive: true, mode: 0o700 });
    }

    write(sessionId: string, texts: string[], isNew: boolean): void {
        const content = texts.map((text) => text.replaceAll(END, ' ') + END).join('');
        this.loaded.delete(sessionId);
        if (isNew) writeFileSync(this.path(sessionId), content, { mode: 0o600 });
        else if (content) appendFileSync(this.path(sessionId), content);
    }

    /** Clears away what belongs to deleted transcripts. */
    keep(sessionIds: Set<string>): void {
        for (const name of readdirSync(this.folder)) {
            const id = name.replace(/\.txt$/, '');
            if (sessionIds.has(id)) continue;
            this.loaded.delete(id);
            rmSync(join(this.folder, name));
        }
    }

    /** Messages containing all words, the latest ones per session. `sessionIds` sets the order. */
    find(query: string, sessionIds: string[]): SearchHit[] {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const hits: SearchHit[] = [];
        if (words.length === 0) return hits;
        for (const sessionId of sessionIds) {
            const content = this.read(sessionId);
            const lower = content.toLowerCase();
            if (!words.every((word) => lower.includes(word))) continue;
            const found = content.split(END).filter((message) => {
                const plain = message.toLowerCase();
                return words.every((word) => plain.includes(word));
            });
            for (const message of found.slice(-PER_SESSION).reverse()) hits.push({ sessionId, text: excerpt(message, words[0] ?? '') });
            if (hits.length >= MAX_HITS) break;
        }
        return hits.slice(0, MAX_HITS);
    }

    private read(sessionId: string): string {
        const known = this.loaded.get(sessionId);
        if (known !== undefined) return known;
        const path = this.path(sessionId);
        const content = existsSync(path) ? readFileSync(path, 'utf8') : '';
        this.loaded.set(sessionId, content);
        return content;
    }

    private path(sessionId: string): string {
        return join(this.folder, `${sessionId}.txt`);
    }
}

function excerpt(message: string, word: string): string {
    const plain = message.replace(/\s+/g, ' ').trim();
    const at = Math.max(0, plain.toLowerCase().indexOf(word));
    const start = Math.max(0, at - AROUND);
    return `${start > 0 ? '…' : ''}${plain.slice(start, at + word.length + AROUND)}${at + word.length + AROUND < plain.length ? '…' : ''}`;
}
