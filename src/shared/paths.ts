/** Only by its look, so that the interface needs to know nothing about the system: on the Mac `\` may be part of a name. */
const isFromWindows = (path: string) => /^[A-Za-z]:[\\/]|^\\\\/.test(path);

export const partsOf = (path: string): string[] => path.split(isFromWindows(path) ? /[\\/]/ : '/');

/** Name of the file or folder at the end of a path. */
export const lastPart = (path: string): string => partsOf(path).at(-1) ?? path;

/** The sign between folders in this path. */
export const separatorOf = (path: string): '/' | '\\' => (isFromWindows(path) ? '\\' : '/');

/** `~/.claude/projects/<project>/memory`, Claude Code makes one for every place it was started in. */
export function isClaudeMemory(folder: string): boolean {
    const [claude, projects, , memory] = partsOf(folder).slice(-4);
    return claude === '.claude' && projects === 'projects' && memory === 'memory';
}
