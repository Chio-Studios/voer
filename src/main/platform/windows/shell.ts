import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { win32 } from 'node:path';
import type { Platform, Start } from '../platform.ts';
import { ask, POWERSHELL, systemFolder } from './helper.ts';

const { join } = win32;
const PACKAGE = 'node_modules\\@anthropic-ai\\claude-code';

const from = (name: string, ...parts: string[]) => (process.env[name] ? [join(process.env[name], ...parts)] : []);

export const programs: Platform['programs'] = {
    usual: [join(homedir(), '.local\\bin'), ...from('APPDATA', 'npm'), ...from('LOCALAPPDATA', 'pnpm'), ...from('ProgramFiles', 'Git\\cmd'), ...from('ProgramFiles', 'nodejs'), ...from('ProgramFiles', 'GitHub CLI'), ...from('ProgramFiles', 'Docker\\Docker\\resources\\bin')],
    fileNames: (name) => [`${name}.exe`, `${name}.cmd`],
    isFullPath: (path) => /^[A-Za-z]:[\\/]|^\\\\/.test(path),
    // What was installed since the sign-in is in the registry, but not yet in the PATH of running programs.
    loginPath: async () => String((await ask('path').catch(() => []))[0] ?? ''),
    start: (path, args) => (/\.(cmd|bat)$/i.test(path) ? { file: join(systemFolder(), 'cmd.exe'), args: ['/d', '/c', path, ...args] } : { file: path, args }),
};

const searched = () => [...(process.env.PATH ?? '').split(';').filter(programs.isFullPath), ...programs.usual];

/**
 * Started directly, without a shell in between: only then the process we know is Claude Code itself, and no argument passes through
 * the quoting rules of `cmd`. From npm there is only a `.cmd`, the program is in the package next to it.
 */
export function findClaude(folders: string[], exists: (path: string) => boolean = existsSync): Start {
    for (const folder of folders) {
        const own = join(folder, 'claude.exe');
        if (exists(own)) return { file: own, args: [] };
        if (!exists(join(folder, 'claude.cmd'))) continue;
        const inside = join(folder, PACKAGE, 'bin\\claude.exe');
        if (exists(inside)) return { file: inside, args: [] };
        const script = join(folder, PACKAGE, 'cli.js');
        const node = [folder, ...folders].map((place) => join(place, 'node.exe')).find(exists);
        if (exists(script) && node) return { file: node, args: [script] };
        return programs.start(join(folder, 'claude.cmd'), []);
    }
    return { file: 'claude.exe', args: [] };
}

function powershell(): string {
    return searched().map((folder) => join(folder, 'pwsh.exe')).find(existsSync) ?? POWERSHELL();
}

export const shell: Platform['shell'] = {
    open: () => ({ file: powershell(), args: ['-NoLogo'] }),
    claude: (args) => {
        const { file, args: first } = findClaude(searched());
        return { file, args: [...first, ...args] };
    },
    program: (path, args) => programs.start(path, args),
    line: (command) => ({ file: powershell(), args: ['-NoLogo', '-NonInteractive', '-Command', command] }),
    // PowerShell prefers the `.ps1` of npm and pnpm, which Windows does not allow by default.
    typed: (command) => `cmd /c ${command}`,
    background: (command, cwd) => {
        const line = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${command}\nif ($LASTEXITCODE) { exit $LASTEXITCODE }`;
        const child = spawn(powershell(), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', line], { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        return { child, output: [child.stdout, child.stderr] };
    },
    endBackground: ({ pid }) => {
        if (pid) execFile(join(systemFolder(), 'taskkill.exe'), ['/pid', String(pid), '/t', '/f'], { windowsHide: true }, () => undefined);
    },
};
