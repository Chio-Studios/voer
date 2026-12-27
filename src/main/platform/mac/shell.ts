import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { run } from '../../lib/run.ts';
import type { Platform } from '../platform.ts';

const MARK = '__PATH__';

export const loginShell = (shell = process.env.SHELL ?? '') => (/\/(zsh|bash)$/.test(shell) ? shell : '/bin/zsh');

export const programs: Platform['programs'] = {
    usual: ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', join(homedir(), '.local/bin'), join(homedir(), '.docker/bin'), '/Applications/Docker.app/Contents/Resources/bin'],
    fileNames: (name) => [name],
    isFullPath: (path) => path.startsWith('/'),
    start: (file, args) => ({ file, args }),
    loginPath: async () => {
        const output = await run(loginShell(), ['-lic', `printf '\\n${MARK}%s\\n' "$PATH"`], { timeout: 10_000 }).catch(() => '');
        return output.split('\n').findLast((line) => line.startsWith(MARK))?.slice(MARK.length) ?? '';
    },
};

/** The login shell brings the PATH and everything from the profile that an app started from the Finder does not have. */
export const shell: Platform['shell'] = {
    open: () => ({ file: loginShell(), args: ['-l'] }),
    claude: (args) => ({ file: loginShell(), args: ['-lic', 'exec claude "$@"', 'claude', ...args] }),
    program: (path, args) => ({ file: loginShell(), args: ['-lic', 'exec "$@"', 'program', path, ...args] }),
    line: (command) => ({ file: loginShell(), args: ['-lic', command] }),
    typed: (command) => command,
    background: (command, cwd) => {
        // The login shell ignores SIGTERM. So it hands over to a plain shell,
        // and everything runs in a group of its own, so that stopping also ends what the command itself started.
        const child = spawn(loginShell(), ['-lic', 'exec /bin/zsh -c "$1" >&3 2>&3 3>&-', 'command', command], { cwd, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe'] });
        const [, , , output] = child.stdio;
        // What the person's own shell reports at startup does not belong to the command, so it has a channel of its own.
        return { child, output: [output && 'read' in output ? output : undefined] };
    },
    endBackground: ({ pid }, isFinal) => {
        if (pid) process.kill(-pid, isFinal ? 'SIGKILL' : 'SIGTERM');
    },
};
