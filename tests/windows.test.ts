import assert from 'node:assert/strict';
import { win32 } from 'node:path';
import { after, test } from 'node:test';
import { isFromSession, stopAnswer } from '../src/main/claude/terminals.ts';
import { explainGitHub } from '../src/main/app/problems.ts';
import { answerToCommand } from '../src/main/claude/worktree-hooks.ts';
import { claude } from '../src/main/platform/windows/claude.ts';
import { readDisks } from '../src/main/platform/windows/disks.ts';
import { diskLevel } from '../src/renderer/system/levels.ts';
import { editorCommand, installedEditors, type Disk } from '../src/main/platform/windows/editors.ts';
import { nativePath, windows } from '../src/main/platform/windows/index.ts';
import { guessFolder, isServer, readList, readListeners, shortCommand } from '../src/main/platform/windows/processes.ts';
import { findClaude, programs } from '../src/main/platform/windows/shell.ts';
import { isClaude, serverKind } from '../src/main/projects/services.ts';
import { shellCommand } from '../src/main/system/processes.ts';
import { appKey, keys } from '../src/renderer/lib/keys.ts';
import { docTarget } from '../src/renderer/lib/doc-link.ts';
import { isClaudeMemory, lastPart } from '../src/shared/paths.ts';
import { pretendSystem } from '../src/shared/platform.ts';
import { de } from '../src/texts/de/index.ts';
import { forWindows, windowsTable } from '../src/texts/windows.ts';

after(() => void pretendSystem(undefined));

const HOME = 'C:\\kim';

test('Windows: paths from Git and Claude Code become one spelling', () => {
    assert.equal(nativePath('c:/code/shop'), 'C:\\code\\shop');
    assert.equal(nativePath('D:\\Spiele\\Shop\\'), 'D:\\Spiele\\Shop');
    assert.equal(nativePath('C:\\'), 'C:\\');
    assert.equal(nativePath('/etc/hosts'), '/etc/hosts');
    assert.deepEqual(['C:\\x', 'c:/x', '\\\\server\\x', 'x\\y', '/x'].map(programs.isFullPath), [true, true, true, false, false]);
});

const raw = (pid: number, ppid: number, started: number, name: string, line: string) => ({ pid, ppid, started, name, line, memory: 1, time: 1 });

test('Windows: processes, a reused number is not a parent', () => {
    const list = readList([raw(4, 0, 0, 'System', ''), raw(10, 4, 1000, 'claude.exe', `"${HOME}\\.local\\bin\\claude.exe" --resume x`), raw(11, 10, 2000, 'node.exe', 'C:\\Program Files\\nodejs\\node.exe server.js'), raw(12, 11, 500, 'game.exe', 'game.exe'), raw(13, 99, 500, 'alt.exe', '')], 11_000);
    assert.deepEqual(list.get(10), { pid: 10, ppid: 4, seconds: 10, command: 'claude --resume x' });
    assert.equal(isClaude(list.get(10)), true);
    assert.deepEqual([list.get(11)?.ppid, list.get(11)?.command], [10, 'node server.js']);
    assert.deepEqual([list.get(12)?.ppid, list.get(13)?.ppid], [0, 0]);
    assert.equal(shortCommand('cmd.exe', 'cmd /c pnpm dev'), 'cmd /c pnpm dev');
    assert.deepEqual(readListeners([{ pid: 11, port: 3000 }, { pid: 11, port: 3000 }, { pid: 4, port: 445 }], list), [{ pid: 11, port: 3000, command: 'node' }]);
});

test('Windows: the folder of a server comes from its command line, its terminal or its session', () => {
    const shop = `${HOME}\\code\\shop`;
    const processes = readList([raw(1, 0, 1, 'claude.exe', 'claude.exe'), raw(2, 1, 2, 'node.exe', `node ${shop}-alt\\server.js`), raw(3, 0, 1, 'node.exe', `"node" "${HOME}/code/shop/node_modules/vite/bin/vite.js"`), raw(4, 0, 1, 'postgres.exe', 'postgres.exe'), raw(5, 0, 1, 'cmd.exe', 'cmd /c pnpm dev'), raw(6, 5, 2, 'node.exe', 'node x.js')]);
    const places = { home: HOME, processes, projects: new Set([`${HOME}\\code`, shop]), started: new Map([[5, 'D:\\Spiel']]) };
    assert.equal(guessFolder(3, places), shop);
    assert.equal(guessFolder(2, places), `${HOME}\\code`);
    assert.equal(guessFolder(6, places), 'D:\\Spiel');
    assert.equal(guessFolder(4, places), undefined);
    assert.equal(serverKind(processes, 3), 'dev');
});

test('Windows: Claude Code starts directly, whether from the installer or from npm', () => {
    const on = (...files: string[]) => (path: string) => files.includes(path);
    const npm = `${HOME}\\AppData\\Roaming\\npm`;
    const inside = `${npm}\\node_modules\\@anthropic-ai\\claude-code`;
    assert.deepEqual(findClaude([npm, `${HOME}\\.local\\bin`], on(`${HOME}\\.local\\bin\\claude.exe`)), { file: `${HOME}\\.local\\bin\\claude.exe`, args: [] });
    assert.deepEqual(findClaude([npm], on(`${npm}\\claude.cmd`, `${inside}\\bin\\claude.exe`)), { file: `${inside}\\bin\\claude.exe`, args: [] });
    assert.deepEqual(findClaude([npm, 'C:\\node'], on(`${npm}\\claude.cmd`, `${inside}\\cli.js`, 'C:\\node\\node.exe')), { file: 'C:\\node\\node.exe', args: [`${inside}\\cli.js`] });
    assert.match(findClaude([npm], on(`${npm}\\claude.cmd`)).file, /cmd\.exe$/);
});

test('Windows: hooks and status line work without a shell script', () => {
    const file = `${HOME}\\AppData\\Roaming\\Voer\\mcp\\1.curl`;
    const hooks = claude.hooks(file) as Record<string, { matcher?: string; hooks: { command: string; args: string[] }[] }[]>;
    assert.deepEqual(hooks.PreToolUse?.map(({ matcher }) => matcher), ['Bash', 'PowerShell']);
    for (const [entry] of Object.values(hooks)) assert.ok(entry?.hooks[0]?.command.endsWith('curl.exe') && entry.hooks[0].args.includes(file));
    const line = claude.statusLine('', '', file);
    assert.doesNotMatch(line, /[\\$`']/);
    assert.match(line, /--config "C:\/kim\/AppData\/Roaming\/Voer\/mcp\/1\.curl"/);
    assert.notEqual(answerToCommand('git worktree add ..\\x'), '');
    assert.equal(claude.isOutput(`${HOME}\\AppData\\Local\\Temp\\claude\\C--code\\s\\tasks\\b1.output`), true);
    assert.equal(claude.isOutput('C:\\Windows\\win.ini'), false);
    assert.equal(shellCommand(`bash -c source /c/kim/.claude/shell-snapshots/s.sh 2>/dev/null || true && eval 'pnpm dev' < /dev/null && pwd`), 'pnpm dev');
});

test('Windows: editors with the version in their folder, never by double-click', () => {
    const folders: Record<string, string[]> = { 'C:\\P\\JetBrains': ['WebStorm 2026.2', 'WebStorm 2026.3'], 'C:\\P': ['Microsoft VS Code'] };
    const disk: Disk = { folders: ['C:\\P'], exists: () => true, list: (folder) => folders[win32.normalize(folder).replace(/\\$/, '')] ?? [] };
    assert.deepEqual(installedEditors(disk).map(({ id }) => id), ['webstorm', 'vscode']);
    assert.deepEqual(editorCommand('', 'C:\\x\\a.ts', 3, false, disk), { file: 'C:\\P\\JetBrains\\WebStorm 2026.3\\bin\\webstorm64.exe', args: ['--line', '3', 'C:\\x\\a.ts'] });
    assert.deepEqual(editorCommand('vscode', 'C:\\x\\a.ts', 3, false, disk).args, ['--goto', 'C:\\x\\a.ts:3']);
    const none = { ...disk, list: () => [] };
    assert.equal(editorCommand('', 'C:\\x\\start.bat', undefined, false, none).file, 'notepad.exe');
    assert.equal(editorCommand('', 'C:\\x', undefined, true, none).file, 'explorer.exe');
});

test('Windows: the finished app is recognized by its program', () => {
    assert.equal(windows.app.folderOf('D:\\Programme\\Voer\\Voer.exe'), 'D:\\Programme\\Voer');
    assert.equal(windows.app.folderOf('C:\\x\\node_modules\\electron\\dist\\electron.exe'), '');
});

test('Keys: ⌘ on the Mac, Ctrl on Windows, where AltGr still writes', () => {
    const press = (key: string, more = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: null, ...more });
    pretendSystem('mac');
    assert.equal(appKey(press('k', { metaKey: true })), 'k');
    assert.equal(appKey(press('k', { ctrlKey: true })), undefined);
    assert.deepEqual([appKey(press('+', { metaKey: true, shiftKey: true })), appKey(press('k', { metaKey: true, shiftKey: true }))], ['+', undefined]);
    assert.equal(keys('⌘K'), '⌘K');
    pretendSystem('windows');
    assert.equal(appKey(press('k', { ctrlKey: true })), 'k');
    assert.equal(appKey(press('K', { ctrlKey: true, shiftKey: true })), 'k');
    assert.equal(appKey(press('@', { ctrlKey: true, altKey: true })), undefined);
    assert.equal(appKey(press('k', { metaKey: true })), undefined);
    const inTerminal = { target: { closest: () => ({}) } as unknown as EventTarget, ctrlKey: true };
    assert.deepEqual([appKey(press('l', inTerminal)), appKey(press('L', { ...inTerminal, shiftKey: true })), appKey(press('0', inTerminal))], [undefined, 'l', '0']);
    assert.equal(keys('⌘K'), 'Strg+K');
});

test('Texts: on Windows none names a Mac or its keys', () => {
    assert.equal(forWindows('Zur Karte (⌘0)', 'de'), 'Zur Karte (Strg+0)');
    assert.equal(forWindows('Enter or ⌘ Enter, ⌘ and Enter, ⌥⌘← →', 'en'), 'Enter or Ctrl+Enter, Ctrl and Enter, Ctrl+Alt+← →');
    const table = windowsTable(de, 'de');
    for (const [area, texts] of Object.entries(table)) {
        // Tells both computers apart, so it has to name the Mac.
        if (area === 'devices') continue;
        for (const name of Object.keys(texts)) {
            const value: unknown = Reflect.get(texts, name);
            if (typeof value === 'string') assert.doesNotMatch(value, /⌘|⌥|\bMac\b|macOS/, `${area}.${name}`);
        }
    }
});

test('Texts: what is put into a text stays as it was written, also on Windows', () => {
    const { sessions, map, devices } = windowsTable(de, 'de');
    assert.equal(sessions.fromDevice('Mac', 'Öffne auf dem Mac die Datei macOS.md mit ⌘O, $& und $1'), 'Von „Mac“: Öffne auf dem Mac die Datei macOS.md mit ⌘O, $& und $1');
    assert.equal(sessions.fromTheMaster('Mac Master', 'Prüfe den Mac'), 'Vom Mac Master: Prüfe den Mac');
    assert.equal(map.last2('Nur auf diesem Mac', 'heute'), de.map.last2('Nur auf diesem Mac', 'heute'));
    assert.match(devices.pairNewNote, /am Mac .* am PC/);
});

test('Windows: names and links from paths, a Mac path with a backslash stays one name', () => {
    assert.equal(lastPart('C:\\code\\shop'), 'shop');
    assert.equal(lastPart('C:/code/shop'), 'shop');
    assert.equal(lastPart('/code/a\\b'), 'a\\b');
    assert.equal(docTarget('C:\\shop\\docs\\info.md', '../README.md#x'), 'C:\\shop\\README.md');
});

test('Windows: an editor or a database in the project is no server to end', () => {
    const shop = 'C:\\code\\shop';
    const processes = readList([
        raw(1, 0, 1, 'webstorm64.exe', `webstorm64.exe --line 3 ${shop}\\vite.config.ts`), raw(2, 1, 2, 'jcef_helper.exe', `jcef_helper.exe ${shop}`), raw(3, 0, 1, 'postgres.exe', `postgres -D ${shop}\\db`),
        raw(4, 1, 2, 'node.exe', `node ${shop}\\node_modules\\vite\\bin\\vite.js`), raw(5, 0, 1, 'powershell.exe', 'powershell.exe'), raw(6, 5, 2, 'node.exe', 'node server.js'), raw(7, 5, 2, 'webstorm64.exe', 'webstorm64 .'), raw(8, 7, 3, 'fsnotifier.exe', 'fsnotifier'),
    ]);
    const places = { home: HOME, processes, projects: new Set([shop]), started: new Map([[5, shop]]) };
    assert.deepEqual([1, 2, 3, 4, 6, 7, 8].map((pid) => isServer(pid, places)), [false, false, false, true, true, false, false]);
});

test('Windows: the person’s own settings for Claude Code reach it, those of a running session do not', () => {
    const names = ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH', 'CLAUDECODE', 'CLAUDE_CODE_SESSION_ID'];
    pretendSystem('windows');
    assert.deepEqual(names.map(isFromSession), [false, false, true, true]);
    pretendSystem('mac');
    assert.deepEqual(names.map(isFromSession), [true, true, true, true]);
});

test('Windows: every fixed drive, first the one with the start folder', () => {
    const answer = [{ name: 'C:', free: 6.9e9, total: 248e9 }, { name: 'd:', free: 120e9, total: 1000e9 }, { name: 'E:', free: 700e9, total: 1000e9 }, { name: 'F:', free: null, total: null }];
    const disks = readDisks(answer, 'e:\\Projects');
    assert.deepEqual(disks.map(({ name }) => name), ['E:', 'C:', 'D:']);
    assert.deepEqual(disks.map((disk) => diskLevel(disk).isTight), [false, true, false]);
});

test('Windows: one project has one path, however it is written', () => {
    const real = 'E:\\Projects\\chio\\game';
    const onDisk = (path: string) => (path.toLowerCase() === real.toLowerCase() ? real : undefined);
    const ways = ['E:/Projects/chio/game', 'e:\\projects\\chio\\game', 'E:\\PROJECTS/chio\\game\\', 'e:/Projects/other/../chio/game'];
    assert.deepEqual([...new Set(ways.map((path) => nativePath(path, onDisk)))], [real]);
    assert.equal(nativePath('e:/new/folder', onDisk), 'E:\\new\\folder');
    assert.equal(nativePath('D:\\link', () => 'E:\\somewhere'), 'D:\\link');
    assert.equal(nativePath('E:/', () => 'E:\\'), 'E:\\');
});

test('Problems: the command to install GitHub CLI fits the system', () => {
    assert.match(windows.setup.install.github, /^winget .*gh auth login$/);
    const { fix } = explainGitHub('spawn gh ENOENT');
    assert.equal(fix?.kind === 'command' && fix.command, process.platform === 'win32' ? 'winget install --id GitHub.cli -e; gh auth login --scopes project' : 'brew install gh && gh auth login --scopes project');
});

test('Folders: the memory of Claude is recognized on both systems', () => {
    assert.deepEqual(['C:\\kim\\.claude\\projects\\C--code\\memory', '/U/kim/.claude/projects/-code/memory', '/U/kim/projects/x/memory', '/U/kim/notes'].map(isClaudeMemory), [true, true, false, false]);
});

test('Windows: the question of cmd after Ctrl+C gets a yes in its language, nothing else does', () => {
    assert.deepEqual(['^C\x1b[?25hBatchvorgang abbrechen (J/N)? ', 'Terminate batch job (Y/N)? ', 'PS C:\\x> ', 'Delete (Y/N)? n\r\nPS C:\\> '].map(stopAnswer), ['J', 'Y', undefined, undefined]);
});
