import { existsSync, realpathSync } from 'node:fs';
import { sep } from 'node:path';
import type { GitHubTask } from '../../shared/github.ts';
import type { Snapshot } from '../../shared/types.ts';
import { repoOf } from '../projects/git.ts';
import { t } from '../../texts/index.ts';

/** Checks what the interface sends before it ends up in commands or paths. */
export const createKnown = (snapshot: () => Snapshot) => ({
    repo(repo: string): string {
        if (repoOf(repo) !== repo) throw new Error(t.app.notAGitRepo);
        return repo;
    },
    ownRepo(repo: string): string {
        if (!snapshot().github.own.includes(repo)) throw new Error(t.app.unknownRepo);
        return repo;
    },
    /** Empty means the main branch. Git checks whether it exists. */
    branch(name: string): string {
        if (name !== '' && (!/^[\w./+-]+$/.test(name) || name.startsWith('-') || name.includes('..'))) throw new Error(t.app.unknownBranch);
        return name;
    },
    localBranch(name: string): string {
        if (typeof name !== 'string' || !/^[^\s~^:?*[\\\x00-\x1f]+$/.test(name) || name.startsWith('-') || name.includes('..')) throw new Error(t.app.unknownBranch);
        return name;
    },
    task(task: GitHubTask): GitHubTask {
        if (!/^[\w.-]+\/[\w.-]+$/.test(task.repo) || !Number.isInteger(task.number)) throw new Error(t.app.unknownTask);
        return { ...task, title: String(task.title).replace(/\s+/g, ' ').slice(0, 200) };
    },
    note(path: string): string {
        if (!snapshot().notes.some((note) => note.path === path)) throw new Error(t.app.unknownNote);
        return path;
    },
    /** The real path, so that no link leads out of the project. */
    doc(path: string): string {
        const full = existsSync(path) ? realpathSync(path) : '';
        if (!full) throw new Error(t.app.thisFileNoLongerExists);
        const isInside = snapshot().projects.some((project) => existsSync(project.path) && full.startsWith(realpathSync(project.path) + sep));
        if (!isInside || !/\.md$/i.test(full)) throw new Error(t.app.onlyMarkdownFiles);
        return full;
    },
});
