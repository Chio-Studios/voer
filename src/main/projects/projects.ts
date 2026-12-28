import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Project } from '../../shared/types.ts';
import { readProject, worktreeOf } from './git.ts';
import { platform } from '../platform/index.ts';
import { mapLimited } from '../lib/run.ts';

const DEPTH = 5;
const SKIP = new Set(['node_modules', 'archiv', 'Library', 'dist', 'build', 'target', 'Pods', 'vendor']);

function repositories(folder: string, depth: number, found: Set<string>): void {
    const isRepo = existsSync(join(folder, '.git'));
    if (isRepo) found.add(folder);
    if (depth === 0 || (isRepo && depth < DEPTH)) return;
    let entries;
    try {
        entries = readdirSync(folder, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)) repositories(join(folder, entry.name), depth - 1, found);
}

/** In the main project Git keeps track of its worktrees, including hidden ones like `.claude/worktrees`. */
export function worktreesOf(repo: string): string[] {
    const folder = join(repo, '.git/worktrees');
    if (!existsSync(folder)) return [];
    return readdirSync(folder)
        .map((name) => join(folder, name, 'gitdir'))
        .filter((file) => existsSync(file))
        .map((file) => dirname(platform.files.native(readFileSync(file, 'utf8').trim())))
        .filter((path) => existsSync(path));
}

/** The main folder of a project. Only if it knows this worktree too, the note in a foreign folder could name any repo. */
export function mainFolderOf(path: string): string | undefined {
    const main = worktreeOf(path);
    if (!main) return path;
    return existsSync(main) && worktreesOf(main).some((worktree) => realpathSync(worktree) === realpathSync(path)) ? main : undefined;
}

/** All repos below the configured folders, plus every one a session has worked in. */
export function findRepositories(roots: string[], fromSessions: string[]): string[] {
    const found = new Set(fromSessions.map(platform.files.native).filter((path) => existsSync(path)));
    for (const root of roots) repositories(platform.files.native(root), DEPTH, found);
    for (const repo of [...found]) for (const path of worktreesOf(repo)) found.add(path);
    return [...found];
}

export async function readProjects(paths: string[]): Promise<Project[]> {
    return mapLimited(paths, 6, readProject);
}
