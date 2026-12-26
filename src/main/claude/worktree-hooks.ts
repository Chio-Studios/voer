import type { Fields } from '../lib/fields.ts';

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

const REFUSED = 'In Vör the app creates worktrees, so that they are in the right place and the local files come along. Use create_worktree for that.';
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n]*\n[\s\S]*?\n[ \t]*\2(?=\n|$)/g;
const STRINGS = /'[^']*'|"(?:\\.|[^"\\])*"/g;
const ADDS = /(?:^|[\n;&|({`]|\b(?:then|do|else|exec|time|command)\s)\s*(?:\w+=\S*\s+)*git(?:\s+-(?:[Cc]\s+\S+|\S+))*\s+worktree\s+add\b/;

/** Does the command itself call `git worktree add`? Quoted text and embedded files don't count. */
export function addsWorktree(command: string): boolean {
    return ADDS.test(command.replace(HEREDOC, '\n').replace(STRINGS, 'x'));
}

/** Answer to Claude Code before a command; empty means: no objection. */
export function answerToCommand(command: string): string {
    if (!addsWorktree(command)) return '';
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REFUSED } });
}

/**
 * Claude Code asks the app where a worktree goes and whether it may be removed. Address and key are in the file,
 * not in the command, which every process can read. An error means the worktree is not created, or stays.
 */
export function worktreeHooks(callFile: string): Fields {
    const call = (event: string, seconds: number) => `/usr/bin/curl -sS --fail-with-body --max-time ${seconds} --config ${quoted(callFile)} -H 'X-Voer-Event: ${event}' --data-binary @-`;
    const ask = (event: string) => `out=$(${call(event, 180)} 2>&1) && printf '%s\\n' "$out" || { printf '%s\\n' "$out" >&2; exit 1; }`;
    // `if` is only a prefilter, it lets every command with `$VAR` or `$(…)` through. And without the app no command may hang.
    const look = `${call('PreToolUse', 3)} 2>/dev/null || exit 0`;
    const command = (line: string, timeout: number, more: Fields = {}) => ({ type: 'command', command: line, timeout, ...more });
    return {
        WorktreeCreate: [{ hooks: [command(ask('WorktreeCreate'), 200)] }],
        WorktreeRemove: [{ hooks: [command(ask('WorktreeRemove'), 200)] }],
        PreToolUse: [{ matcher: 'Bash', hooks: [command(look, 5, { if: 'Bash(git *)' })] }],
    };
}
