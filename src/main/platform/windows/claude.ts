import { tmpdir } from 'node:os';
import { win32 } from 'node:path';
import type { Fields } from '../../lib/fields.ts';
import type { ClaudeCalls } from '../platform.ts';
import { systemFolder } from './helper.ts';

/** Part of Windows since 2018, so nothing has to be installed for it. */
const curl = () => win32.join(systemFolder(), 'curl.exe');
const slashes = (path: string) => path.replaceAll('\\', '/');

/**
 * Without a shell: `args` starts the program directly, so it does not matter whether Git Bash is there.
 * Everything else as on the Mac, see `mac/claude.ts`.
 */
function hooks(callFile: string): Fields {
    const call = (event: string, seconds: number, timeout: number, more: Fields = {}) => ({ type: 'command', command: curl(), args: ['-sS', '--fail-with-body', '--max-time', String(seconds), '--config', callFile, '-H', `X-Voer-Event: ${event}`, '--data-binary', '@-'], timeout, ...more });
    return {
        WorktreeCreate: [{ hooks: [call('WorktreeCreate', 180, 200)] }],
        WorktreeRemove: [{ hooks: [call('WorktreeRemove', 180, 200)] }],
        PreToolUse: ['Bash', 'PowerShell'].map((tool) => ({ matcher: tool, hooks: [call('PreToolUse', 3, 5, { if: `${tool}(git *)` })] })),
    };
}

export const claude: ClaudeCalls = {
    hooks,
    // Claude Code runs this line in Git Bash or in PowerShell. Both understand it: slashes, double quotes and nothing else.
    statusLine: (_folder, _original, callFile) => `${slashes(curl())} -sS --max-time 3 --config "${slashes(callFile)}" -H "X-Voer-Event: Status" --data-binary "@-"`,
    scratch: () => win32.join(tmpdir(), 'claude'),
    isOutput: (path) => /^[A-Za-z]:\\.+\\Temp\\claude(?:-\d+)?\\.+\\tasks\\[\w-]+\.output$/i.test(path),
};
