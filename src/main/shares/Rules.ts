import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { SharedFile, SharedFileList } from '../../shared/shares.ts';
import { realPath, SafeFolder, WithheldError } from './SafeFolder.ts';
import { partsOf, privateNames } from './withheld.ts';

const CONVENTIONS = ['conventions', 'konventionen'];
const KINDS = ['rules', 'skills', 'agents'];

export interface RulePlaces {
    /** The folder of Claude Code in the home folder. */
    claude: string;
    workspace: string;
    knowledgeRoots: string[];
    hidden: string[];
}

/** `prefix` is how both devices name it, wherever it lies on each of them. */
interface Source {
    prefix: string;
    root: string;
    /** Only this file of the folder. */
    only?: string;
}

/** What tells Claude how to work here: CLAUDE.md, rules, skills, agents and the folder with the conventions. */
export class Rules {
    private readonly places: () => RulePlaces;

    constructor(places: () => RulePlaces) {
        this.places = places;
    }

    private sources(): Source[] {
        const { claude, workspace, knowledgeRoots } = this.places();
        const found: Source[] = [];
        const add = (prefix: string, path: string) => {
            // These places are often links to a repo, that is the person's own decision. Below them links do not count.
            if (!existsSync(path)) return;
            const real = realPath(path);
            found.push(statSync(real).isFile() ? { prefix, root: dirname(real), only: basename(real) } : { prefix, root: real });
        };
        add('CLAUDE.md', join(claude, 'CLAUDE.md'));
        if (workspace) add('start/CLAUDE.md', join(workspace, 'CLAUDE.md'));
        for (const home of [claude, ...(workspace ? [join(workspace, '.claude')] : [])]) {
            for (const kind of KINDS) {
                const folder = join(home, kind);
                // Every skill can be a link of its own.
                if (kind === 'skills' && existsSync(folder)) for (const name of readdirSync(folder).filter((entry) => !entry.startsWith('.'))) add(`skills/${name}`, join(folder, name));
                else add(kind, folder);
            }
        }
        for (const root of knowledgeRoots) for (const name of CONVENTIONS) add('conventions', join(root, name));
        return found;
    }

    private folder(root: string): SafeFolder {
        return new SafeFolder({ root, includes: [''], excludes: [], privateNames: privateNames(this.places().hidden) });
    }

    async list(): Promise<SharedFileList> {
        const files = new Map<string, SharedFile>();
        const withheld: SharedFileList['withheld'] = [];
        for (const { prefix, root, only } of this.sources()) {
            const folder = this.folder(root);
            if (only) {
                const file = await folder.describe(only).catch(() => undefined);
                if (file && !files.has(prefix)) files.set(prefix, { ...file, path: prefix });
                continue;
            }
            const list = await folder.list();
            for (const file of list.files) if (!files.has(`${prefix}/${file.path}`)) files.set(`${prefix}/${file.path}`, { ...file, path: `${prefix}/${file.path}` });
            withheld.push(...list.withheld.map(({ path, reason }) => ({ path: `${prefix}/${path}`, reason })));
        }
        return { files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)), withheld };
    }

    private placeOf(path: string): { root: string; path: string } | undefined {
        for (const { prefix, root, only } of this.sources()) {
            if (only ? path === prefix : path.startsWith(`${prefix}/`)) {
                const inside = only ?? path.slice(prefix.length + 1);
                if (existsSync(join(root, inside))) return { root, path: inside };
            }
        }
        return undefined;
    }

    async read(path: string): Promise<{ data: Buffer; hash: string }> {
        const place = partsOf(path) && this.placeOf(path);
        if (!place) throw new WithheldError('unreadable');
        return this.folder(place.root).read(place.path);
    }

    /** Where a rule from another device belongs here: over the one with the same name, otherwise next to the others. */
    targetOf(path: string): { root: string; path: string } {
        const known = partsOf(path) && this.placeOf(path);
        if (known) return known;
        const { claude, workspace } = this.places();
        const source = this.sources().find(({ prefix, only }) => !only && path.startsWith(`${prefix}/`));
        if (source) return { root: source.root, path: path.slice(source.prefix.length + 1) };
        if (path === 'start/CLAUDE.md' && workspace) return { root: realPath(workspace), path: 'CLAUDE.md' };
        // The folder itself is often a link to a repo as well.
        const kind = KINDS.find((entry) => path.startsWith(`${entry}/`));
        if (kind && existsSync(join(claude, kind))) return { root: realPath(join(claude, kind)), path: path.slice(kind.length + 1) };
        if (path === 'CLAUDE.md' || kind) return { root: realPath(claude), path };
        throw new WithheldError('unreadable');
    }
}
