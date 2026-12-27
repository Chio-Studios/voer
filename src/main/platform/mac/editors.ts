import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Editor } from '../../../shared/setup.ts';
import { run } from '../../lib/run.ts';

interface KnownEditor extends Editor {
    app: string;
    command?: string;
    lineFlag?: string;
}

const EDITORS: KnownEditor[] = [
    { id: 'webstorm', name: 'WebStorm', app: 'WebStorm' },
    { id: 'idea', name: 'IntelliJ IDEA', app: 'IntelliJ IDEA' },
    { id: 'phpstorm', name: 'PhpStorm', app: 'PhpStorm' },
    { id: 'pycharm', name: 'PyCharm', app: 'PyCharm' },
    { id: 'vscode', name: 'VS Code', app: 'Visual Studio Code', command: 'Contents/Resources/app/bin/code', lineFlag: '--goto' },
    { id: 'cursor', name: 'Cursor', app: 'Cursor', command: 'Contents/Resources/app/bin/cursor', lineFlag: '--goto' },
    { id: 'windsurf', name: 'Windsurf', app: 'Windsurf', command: 'Contents/Resources/app/bin/windsurf', lineFlag: '--goto' },
    { id: 'zed', name: 'Zed', app: 'Zed', command: 'Contents/MacOS/cli' },
    { id: 'sublime', name: 'Sublime Text', app: 'Sublime Text', command: 'Contents/SharedSupport/bin/subl' },
];
const FOLDERS = ['/Applications', join(homedir(), 'Applications')];

const appOf = ({ app }: KnownEditor, folders: string[]) => folders.map((folder) => join(folder, `${app}.app`)).find((path) => existsSync(path));

export function installedEditors(folders = FOLDERS): Editor[] {
    return EDITORS.filter((editor) => appOf(editor, folders)).map(({ id, name }) => ({ id, name }));
}

/** `open` on its own would run scripts and programs, and a foreign repo can contain both. */
function openArgs(path: string): string[] {
    if (statSync(path, { throwIfNoEntry: false })?.isDirectory()) return /\.(app|pkg|workflow|action|prefpane|bundle|plugin)$/i.test(path) ? ['-R', path] : [path];
    return ['-t', path];
}

export function editorCommand(chosen: string, path: string, line?: number, folders = FOLDERS): [command: string, args: string[]] {
    const installed = EDITORS.filter((editor) => appOf(editor, folders));
    const editor = installed.find(({ id }) => id === chosen) ?? installed[0];
    const app = editor && appOf(editor, folders);
    if (!editor || !app) return ['open', openArgs(path)];
    if (!editor.command) return ['open', ['-na', app, '--args', ...(line ? ['--line', String(line)] : []), path]];
    return [join(app, editor.command), [...(line && editor.lineFlag ? [editor.lineFlag] : []), line ? `${path}:${line}` : path]];
}

export async function openEditor(chosen: string, path: string, line?: number): Promise<void> {
    await run(...editorCommand(chosen, path, line));
}
