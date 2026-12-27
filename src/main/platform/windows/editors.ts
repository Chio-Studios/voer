import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { win32 } from 'node:path';
import type { Editor } from '../../../shared/setup.ts';
import type { Start } from '../platform.ts';

const { join } = win32;

interface KnownEditor extends Editor {
    /** Below one of the folders for programs. JetBrains puts the version into the folder name. */
    places: { folder: string; program: string }[];
    lineArgs: (path: string, line: number) => string[];
}

const goto = (path: string, line: number) => ['--goto', `${path}:${line}`];
const jetBrains = (id: string, name: string, program: string): KnownEditor => ({ id, name, places: [`JetBrains\\${name}`, name].map((folder) => ({ folder, program: `bin\\${program}64.exe` })), lineArgs: (path, line) => ['--line', String(line), path] });

const EDITORS: KnownEditor[] = [
    jetBrains('webstorm', 'WebStorm', 'webstorm'),
    jetBrains('idea', 'IntelliJ IDEA', 'idea'),
    jetBrains('phpstorm', 'PhpStorm', 'phpstorm'),
    jetBrains('pycharm', 'PyCharm', 'pycharm'),
    jetBrains('rider', 'Rider', 'rider'),
    { id: 'vscode', name: 'VS Code', places: [{ folder: 'Microsoft VS Code', program: 'Code.exe' }], lineArgs: goto },
    { id: 'cursor', name: 'Cursor', places: [{ folder: 'cursor', program: 'Cursor.exe' }], lineArgs: goto },
    { id: 'windsurf', name: 'Windsurf', places: [{ folder: 'Windsurf', program: 'Windsurf.exe' }], lineArgs: goto },
    { id: 'zed', name: 'Zed', places: [{ folder: 'Zed', program: 'Zed.exe' }], lineArgs: (path, line) => [`${path}:${line}`] },
    { id: 'sublime', name: 'Sublime Text', places: [{ folder: 'Sublime Text', program: 'sublime_text.exe' }], lineArgs: (path, line) => [`${path}:${line}`] },
];

const PROGRAMS = new Set(EDITORS.flatMap(({ places }) => places.map(({ program }) => win32.basename(program, '.exe').toLowerCase())));

/** `command` as in the list of processes, starting with the name of the program. */
export const isEditor = (command: string) => PROGRAMS.has(command.split(' ')[0]?.toLowerCase() ?? '');

/** What this needs from the disk, so that it can be checked on any system. */
export interface Disk {
    folders: string[];
    exists: (path: string) => boolean;
    list: (folder: string) => string[];
}

const disk = (): Disk => ({
    folders: [...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, 'Programs')] : []), process.env.ProgramFiles ?? 'C:\\Program Files'],
    exists: existsSync,
    list: (folder) => {
        try {
            return readdirSync(folder);
        } catch {
            return [];
        }
    },
});

function programOf({ places }: KnownEditor, { folders, exists, list }: Disk): string | undefined {
    for (const base of folders) {
        for (const { folder, program } of places) {
            const [parent, start] = [join(base, win32.dirname(folder)), win32.basename(folder)];
            // The newest version last, `WebStorm 2026.3` after `WebStorm 2026.2`.
            const found = list(parent).filter((name) => name === start || name.startsWith(`${start} `)).sort().reverse();
            const path = found.map((name) => join(parent, name, program)).find(exists);
            if (path) return path;
        }
    }
    return undefined;
}

export const installedEditors = (on: Disk = disk()): Editor[] => EDITORS.filter((editor) => programOf(editor, on)).map(({ id, name }) => ({ id, name }));

/** Without an editor never by double-click: that would run scripts and programs, and a foreign repo can contain both. */
export function editorCommand(chosen: string, path: string, line: number | undefined, isFolder: boolean, on: Disk = disk()): Start {
    const installed = EDITORS.filter((editor) => programOf(editor, on));
    const editor = installed.find(({ id }) => id === chosen) ?? installed[0];
    const file = editor && programOf(editor, on);
    if (!editor || !file) return { file: isFolder ? 'explorer.exe' : 'notepad.exe', args: [path] };
    return { file, args: line ? editor.lineArgs(path, line) : [path] };
}

/** The program is the editor itself and runs as long as its window, so nobody waits for its end. */
export function openEditor(chosen: string, path: string, line?: number): Promise<void> {
    const { file, args } = editorCommand(chosen, path, line, statSync(path, { throwIfNoEntry: false })?.isDirectory() === true);
    return new Promise((resolve, reject) => {
        const child = spawn(file, args, { detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => {
            child.unref();
            resolve();
        });
    });
}
