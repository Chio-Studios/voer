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
