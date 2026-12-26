import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import type { PadFile } from '../../shared/types.ts';

const GENERAL = 'general';

/** A project name becomes a file name; through it the map attaches the notepad to its project. */
export function padName(project: string): string {
    return project.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || GENERAL;
}

/** In the first knowledge folder, but never in the memory of Claude: that belongs to one project and Claude tidies it up. */
export function padFolder(knowledgeRoots: string[], claude: string, own: string): string {
    return join(knowledgeRoots.find((folder) => !folder.startsWith(claude + sep)) ?? own, 'notepads');
}

/** Notepads are ordinary Markdown files that Claude and any editor can read too. */
export class Pads {
    private readonly folder: string;

    constructor(folder: string) {
        this.folder = folder;
    }

    list(): PadFile[] {
        if (!existsSync(this.folder)) return [];
        return readdirSync(this.folder)
            .filter((file) => file.endsWith('.md'))
            .map((file) => ({ name: basename(file, '.md'), path: join(this.folder, file), updatedAt: statSync(join(this.folder, file)).mtimeMs }))
            .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    read(name: string): string {
        const path = this.pathOf(name);
        return existsSync(path) ? readFileSync(path, 'utf8') : '';
    }

    /** `basis` is the state the change is based on. If someone else has written in the meantime, both texts are kept. */
    save(name: string, text: string, basis: string): string {
        const path = this.pathOf(name);
        const current = this.read(name);
        if (current === text) return text;
        const next = current === basis ? text : `${text.trimEnd()}\n\n---\n\n${current}`;
        mkdirSync(this.folder, { recursive: true });
        writeFileSync(`${path}.tmp`, next);
        renameSync(`${path}.tmp`, path);
        return next;
    }

    pathOf(name: string): string {
        return join(this.folder, `${padName(name)}.md`);
    }
}
