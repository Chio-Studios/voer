import { existsSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { OpenTerminal, Settings } from '../../shared/types.ts';
import { type Fields, isFields } from '../lib/fields.ts';
import { readJson, writeJson } from '../lib/json-file.ts';
import { APP_NAME } from '../../shared/product.ts';
import { worktreeOf } from '../projects/git.ts';
import { worktreePlaces } from '../projects/worktrees.ts';

interface Places {
    /** `~/.claude` */
    claude: string;
    /** Data folder of the app. */
    data: string;
    /** Where Claude Code keeps the temporary files of each session. */
    scratch: string;
}

type Bound = Pick<Settings, 'workspace' | 'knowledgeRoots' | 'dayFolder' | 'staysInProject'>;

/** Does this window work on a project? The master and sessions in the workspace folder do not. */
export function isInProject({ kind, role, cwd }: Pick<OpenTerminal, 'kind' | 'role' | 'cwd'>, workspace: string): boolean {
    return kind === 'claude' && role !== 'master' && cwd !== workspace && !workspace.startsWith(cwd + sep);
}

/** This is how Claude Code names the folder for a start location. */
export const memoryFolder = (claude: string, workspace: string) => join(claude, 'projects', workspace.replace(/[^a-zA-Z0-9]/g, '-'), 'memory');

/** All sessions share one memory, no matter which project they start in. */
function sharedMemory(claude: string, workspace: string): string | undefined {
    const own = readJson(join(claude, 'settings.json'));
    return isFields(own) && typeof own.autoMemoryDirectory === 'string' ? undefined : memoryFolder(claude, workspace);
}

/** What a session in a project gets as additional settings. */
export function projectSettings(cwd: string, { workspace, knowledgeRoots, dayFolder, staysInProject }: Bound, { claude, scratch }: Places): Fields {
    const memory = sharedMemory(claude, workspace);
    const shared = [...new Set([...knowledgeRoots, dayFolder, memory ?? '', scratch, ...(worktreeOf(cwd) ? [] : worktreePlaces(cwd, workspace))].filter(Boolean))];
    return {
        ...(memory ? { autoMemoryDirectory: memory } : {}),
        permissions: { additionalDirectories: shared, ...(staysInProject ? { blockWritesOutsideWorkingDirectories: true } : {}) },
    };
}

/** Has the person told Claude Code that they trust this folder or one above it? Only read, the answer stays with them. */
export function isTrusted(claude: string, folder: string): boolean {
    const saved = readJson(`${claude}.json`);
    const known = isFields(saved) && isFields(saved.projects) ? saved.projects : {};
    for (let current = folder; ; current = dirname(current)) {
        // On Windows Claude Code writes its folders with slashes.
        const entry = known[current] ?? known[current.replaceAll('\\', '/')];
        if (isFields(entry) && entry.hasTrustDialogAccepted === true) return true;
        if (current === dirname(current)) return false;
    }
}

const skillsIn = (workspace: string) => join(workspace, '.claude/skills');

/** There are skills in the start folder, but Claude Code does not know yet whether it may use them. */
export const awaitsTrust = (workspace: string, claude: string): boolean => existsSync(skillsIn(workspace)) && !isTrusted(claude, workspace);

/**
 * Claude Code does not find skills from the start folder inside a project. As a plugin of their own they come along without
 * giving access to anything else. With `--add-dir` it would ask again for every session.
 */
export function skillArgs(workspace: string, { claude, data }: Places): string[] {
    const skills = skillsIn(workspace);
    if (!existsSync(skills) || !isTrusted(claude, workspace)) return [];
    const plugin = join(data, 'skills');
    const link = join(plugin, 'skills');
    if (targetOf(link) !== skills) {
        rmSync(link, { force: true });
        writeJson(join(plugin, '.claude-plugin/plugin.json'), { name: APP_NAME.toLowerCase(), version: '1.0.0', description: 'Skills from the start folder' });
        // Windows only allows this kind of link without special rights, the others don't look at it.
        symlinkSync(skills, link, 'junction');
    }
    return ['--plugin-dir', plugin];
}

function targetOf(link: string): string | undefined {
    try {
        return readlinkSync(link).replace(/\\$/, '');
    } catch {
        return undefined;
    }
}
