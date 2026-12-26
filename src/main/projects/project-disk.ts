import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ProjectDisk, ProjectFolder } from '../../shared/project.ts';
import type { Project } from '../../shared/types.ts';
import { mapLimited, run } from '../lib/run.ts';
import { sizeOf } from '../system/cleanup.ts';
import { readBranches } from './branches.ts';
import { worktreeOf } from './git.ts';
import { whyKeep } from './worktrees.ts';
import { t } from '../../texts/index.ts';
import { byAlphabet } from '../../shared/words.ts';

const COMMITS = 6;
const MOST_DOCS = 14;
const SIZE_LASTS = 10 * 60_000;

function docsOf(repo: string): ProjectDisk['docs'] {
    const markdown = (folder: string) => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith('.md')).map((entry) => ({ name: entry.name, path: join(folder, entry.name) })) : []);
    const inDocs = markdown(join(repo, 'docs')).sort((a, b) => byAlphabet(a.name, b.name));
    return [...markdown(repo).filter(({ name }) => /^(README|CLAUDE)\.md$/i.test(name)), ...inDocs].slice(0, MOST_DOCS);
}

async function commitsOf(repo: string): Promise<ProjectDisk['commits']> {
    const output = await run('git', ['log', `-${COMMITS}`, '--format=%H%x09%ct%x09%s'], { cwd: repo }).catch(() => '');
    return output.split('\n').filter(Boolean).map((line) => {
        const [sha = '', time = '0', ...subject] = line.split('\t');
        return { sha, at: Number(time) * 1000, subject: subject.join('\t') };
    });
}

/** What is really on disk for a project, whether asked from the main folder or from a worktree. */
export async function readProjectDisk(path: string, projects: Project[]): Promise<ProjectDisk> {
    const main = worktreeOf(path) ?? path;
    const worktrees = projects.filter((project) => project.worktreeOf === main).map((project) => project.path);
    const [branches, commits, kept] = await Promise.all([
        readBranches(main),
        commitsOf(path),
        mapLimited(worktrees, 4, async (folder): Promise<ProjectFolder> => ({ path: folder, isMain: false, keep: await whyKeep(folder).catch(() => t.git.gitGivesNoInformation) })),
    ]);
    return { folders: [{ path: main, isMain: true, keep: t.git.mainFolder }, ...kept], branches, commits, docs: docsOf(path) };
}

const sizes = new Map<string, { at: number; size: Promise<number> }>();

/** Counting takes a while for large folders, so it is asked one by one and remembered for ten minutes. */
export function folderSize(path: string, now = Date.now()): Promise<number> {
    const known = sizes.get(path);
    if (known && now - known.at < SIZE_LASTS) return known.size;
    const size = sizeOf(path);
    sizes.set(path, { at: now, size });
    return size;
}
