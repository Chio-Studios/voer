import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import type { Note } from '../../shared/types.ts';

const MAX_NOTES = 3000;

function markdownFiles(folder: string, hidden: Set<string>, found: string[] = []): string[] {
    let entries;
    try {
        entries = readdirSync(folder, { withFileTypes: true });
    } catch {
        return found;
    }
    for (const entry of entries) {
        if (found.length >= MAX_NOTES) break;
        if (entry.name.startsWith('.') || entry.name === 'node_modules' || hidden.has(entry.name)) continue;
        const path = join(folder, entry.name);
        if (entry.isDirectory()) markdownFiles(path, hidden, found);
        else if (entry.name.endsWith('.md')) found.push(path);
    }
    return found;
}

const nameOf = (path: string) => basename(path, '.md').toLowerCase();

export function parseNote(content: string): { title: string; excerpt: string; targets: string[] } {
    const front = /^---\n([\s\S]*?)\n---\n?/.exec(content);
    const body = front ? content.slice(front[0].length) : content;
    const heading = /^#\s+(.+)$/m.exec(body)?.[1];
    const named = /^name:\s*(.+)$/m.exec(front?.[1] ?? '')?.[1];
    const targets = [...body.matchAll(/\[\[([^\]|#]+)[^\]]*\]\]|\]\(([^)\s]+\.md)(?:#[^)]*)?\)/g)].map((match) => nameOf(match[1] ?? match[2] ?? ''));
    const excerpt = body
        .replace(/^#.*$/gm, '')
        .replace(/\[\[([^\]]+)\]\]|\[([^\]]+)\]\([^)]*\)/g, '$1$2')
        .replace(/[*`>|]/g, '')
        .trim()
        .slice(0, 600);
    return { title: (heading ?? named ?? '').replace(/[*`]/g, '').trim(), excerpt, targets };
}

function folderOf(root: string, path: string): string {
    const parts = relative(root, path).split(sep);
    return parts.length > 1 ? (parts[0] ?? '') : basename(root);
}

const cache = new Map<string, { mtimeMs: number; parsed: ReturnType<typeof parseNote> }>();

function parsedNote(path: string): ReturnType<typeof parseNote> {
    const { mtimeMs } = statSync(path);
    const known = cache.get(path);
    if (known?.mtimeMs === mtimeMs) return known.parsed;
    const parsed = parseNote(readFileSync(path, 'utf8'));
    cache.set(path, { mtimeMs, parsed });
    return parsed;
}

export function readNotes(roots: string[], hiddenFolders: string[]): Note[] {
    const hidden = new Set(hiddenFolders);
    const files = roots.flatMap((root) => markdownFiles(root, hidden).map((path) => ({ root, path })));
    const byName = new Map(files.map(({ path }) => [nameOf(path), path]));
    return files.map(({ root, path }) => {
        const { title, excerpt, targets } = parsedNote(path);
        const links = [...new Set(targets.flatMap((target) => byName.get(target) ?? []))].filter((target) => target !== path);
        return { id: path, path, title: title || basename(path, '.md'), folder: folderOf(root, path), excerpt, links };
    });
}
