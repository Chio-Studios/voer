import type { OpenTerminal } from '../../shared/types.ts';
import { answerToCommand } from '../claude/worktree-hooks.ts';
import { type Fields, isFields } from '../lib/fields.ts';
import { repoOf, worktreeOf } from '../projects/git.ts';
import { addDayWorktree, createWorktree, removeWorktree, slug } from '../projects/worktrees.ts';

interface WorktreeDeskDeps {
    workspace: () => string;
    terminals: () => OpenTerminal[];
    boundProject: (terminalId: string) => string | undefined;
    startClaude: (project: string) => OpenTerminal;
    /** The new worktree should show up as a project right away. */
    onCreated: (path: string) => Promise<void>;
}

/** Creates worktrees and clears them away, whether the interface, a session or Claude Code itself asks. */
export class WorktreeDesk {
    private readonly deps: WorktreeDeskDeps;

    constructor(deps: WorktreeDeskDeps) {
        this.deps = deps;
    }

    /** A session beside the one already working in the project, with its own folder and branch. */
    async startBeside(project: string): Promise<OpenTerminal> {
        const { path } = await addDayWorktree(project, this.deps.workspace());
        await this.deps.onCreated(path);
        return this.deps.startClaude(path);
    }

    private projectFor(terminalId: string, wanted: string): string {
        const terminal = this.deps.terminals().find((entry) => entry.id === terminalId);
        const repo = repoOf(wanted || terminal?.project || terminal?.cwd || '');
        if (!repo || repo === this.deps.workspace()) throw new Error('Name the project with project, full path.');
        return repo;
    }

    async create(terminalId: string, { project, name }: { project: string; name: string }): Promise<string> {
        const repo = this.projectFor(terminalId, project);
        const bound = this.deps.boundProject(terminalId);
        if (bound && (worktreeOf(repo) ?? repo) !== (worktreeOf(bound) ?? bound)) throw new Error('This session only works on its own project.');
        const short = slug(name);
        const { path, branch } = await createWorktree(repo, this.deps.workspace(), { name: short, branch: short });
        await this.deps.onCreated(path);
        return `Worktree: ${path}, branch ${branch}. Install dependencies there first.`;
    }

    async answer(terminalId: string, event: string, input: Fields): Promise<string> {
        if (event === 'WorktreeRemove') {
            await removeWorktree(String(input.worktree_path ?? ''));
            return '';
        }
        if (event === 'PreToolUse') return answerToCommand(isFields(input.tool_input) ? String(input.tool_input.command ?? '') : '');
        if (event !== 'WorktreeCreate') throw new Error('Unknown event');
        const here = repoOf(String(input.cwd ?? ''));
        const repo = this.projectFor(terminalId, here === this.deps.workspace() ? '' : (here ?? ''));
        const name = slug(String(input.name ?? ''));
        return (await createWorktree(repo, this.deps.workspace(), { name, branch: `worktree-${name}` })).path;
    }
}
