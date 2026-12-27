import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { Move } from '../../shared/moves.ts';
import { SpokenError, t } from '../../texts/index.ts';

/**
 * A repo can bring its own Git settings along if it comes from an archive instead of a server. Many of them name programs, and Git
 * starts some of those as soon as someone only looks at the repo. Two things stand against that:
 * While reading, everything is off that Git could start beyond its own code, in every repo.
 * What is left needs the trust of the person: filters while reading, and everything Git needs for a push or a new worktree.
 */
export interface OwnPrograms {
    repo: string;
    /** One line per setting. Empty if the settings can't be read completely, then the repo is not read at all. */
    commands: string[];
    /** Stands for this repo with exactly these settings. If they change, the app asks again. */
    key: string;
}

/** `change` creates or removes worktrees. `push` is the only one with the hooks of the repo, the push window names them before. */
export type GitUse = 'read' | 'change' | 'push';

type Setting = [name: string, value: string];

/** Also decides over what the repo says. Submodules have settings of their own, so nobody looks into them. */
const ALWAYS: Setting[] = [
    ['core.fsmonitor', 'false'],
    ['diff.ignoreSubmodules', 'dirty'],
    ['log.showSignature', 'false'],
    ['safe.bareRepository', 'explicit'],
];
const NO_HOOKS: Setting = ['core.hooksPath', '/dev/null'];
const NEVER_ASKS = { GIT_PAGER: 'cat', GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' };
/** Missing objects would otherwise be fetched, with the programs for the connection. Versions before 2.45 only know the second one. */
const NO_NETWORK = { GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none' };

const FILTER = /^filter\.(.+)\.(clean|smudge|process)$/s;
/**
 * Everything the calls of this app could start. Not in here, because it never comes to that: hooks (off, or named before the push),
 * pager and editor (replaced), drivers for merging, `difftool`, `trailer` and the like (the app never calls them).
 */
const PROGRAMS = [
    FILTER,
    /^gpg\.(?:.+\.)?program$/s,
    /^gpg\.ssh\.defaultkeycommand$/,
    /^core\.(?:sshcommand|gitproxy|askpass|alternaterefscommand)$/,
    /^credential\.(?:.+\.)?helper$/s,
    /^diff\.external$/,
    /^diff\..+\.(?:command|textconv)$/s,
    /^remote\..+\.(?:uploadpack|receivepack|vcs)$/s,
    /^protocol\.(?:.+\.)?allow$/s,
    /^hook\..+\.command$/s,
    /^gc\.recentobjectshook$/,
];
/** Git LFS sets these up in many repos. The helpers belong to Git, macOS or Git for Windows. */
const HARMLESS = [/^git-lfs (?:clean|smudge|filter-process)(?: --skip)?(?: --)?(?: %f)?$/, /^(?:osxkeychain|cache|store|manager|manager-core|wincred)$/];
/** If none of these words is in the file, there is no need to ask Git. */
const HINTS = /filter|include|gpg|command|proxy|askpass|helper|external|textconv|pack|vcs|allow|hook/i;
const CONFIG_LIMIT = 1_000_000;

let trusted = new Set<string>();
const suspicious = new Map<string, OwnPrograms>();
const known = new Map<string, { text: string; found: Setting[] }>();

export const trustRepos = (keys: string[]) => (trusted = new Set(keys));

/** Repos whose own programs are held back right now. */
export const heldBack = (): OwnPrograms[] => [...new Map([...suspicious.values()].filter(({ repo, key }) => !trusted.has(key) && existsSync(repo)).map((entry) => [entry.key, entry])).values()];

/** Empty if there is no such file. What can't be read completely must not look as if it were harmless. */
function readText(path: string): string {
    const info = statSync(path, { throwIfNoEntry: false });
    if (!info) return '';
    if (!info.isFile() || info.size > CONFIG_LIMIT) throw new Error(`Can't be read: ${path}`);
    return readFileSync(path, 'utf8');
}

interface Place {
    repo: string;
    gitFolder: string;
    /** Shared by a repo and its worktrees. */
    common: string;
}

function placeOf(folder: string): Place | undefined {
    for (let current = resolve(folder); ; current = dirname(current)) {
        const entry = join(current, '.git');
        const info = statSync(entry, { throwIfNoEntry: false });
        if (info) {
            // In worktrees and submodules `.git` is a file that says where the folder is.
            const gitFolder = info.isDirectory() ? entry : resolve(current, /^gitdir: (.+)$/m.exec(readText(entry))?.[1]?.trim() ?? '.git');
            return { repo: current, gitFolder, common: resolve(gitFolder, readText(join(gitFolder, 'commondir')).trim() || '.') };
        }
        if (current === dirname(current)) return undefined;
    }
}

/** Programs from the settings of the repo itself. The person's own global ones are none of our business. */
function programsOf({ repo, gitFolder, common }: Place): Setting[] {
    const text = [join(common, 'config'), join(gitFolder, 'config.worktree')].map(readText).join('\n');
    if (!HINTS.test(text)) return [];
    const before = known.get(gitFolder);
    // An included file can change without this one changing.
    if (before?.text === text && !/include/i.test(text)) return before.found;
    const listed = execFileSync('git', ['config', '--list', '--show-scope', '--includes', '-z'], { windowsHide: true, cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 16 * CONFIG_LIMIT, env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(repo) } });
    const parts = listed.split('\0');
    const found = parts.flatMap((scope, index): Setting[] => {
        if (index % 2 === 1 || (scope !== 'local' && scope !== 'worktree')) return [];
        const [name = '', ...value] = (parts[index + 1] ?? '').split('\n');
        const command = value.join('\n').trim();
        return PROGRAMS.some((kind) => kind.test(name)) && command && !HARMLESS.some((kind) => kind.test(command)) ? [[name, command]] : [];
    });
    known.set(gitFolder, { text, found });
    return found;
}

const keyOf = (common: string, programs: Setting[]) => createHash('sha256').update(JSON.stringify([common, programs])).digest('hex').slice(0, 24);

/** The trust for a repo goes along when its folder moves, as long as its programs are still the same. */
export function movedTrust(keys: string[], moves: Move[]): string[] {
    const added = moves.flatMap(({ from, to }) => {
        const common = join(to, '.git');
        try {
            const programs = programsOf({ repo: to, gitFolder: common, common });
            return programs.length > 0 && keys.includes(keyOf(join(from, '.git'), programs)) ? [keyOf(common, programs)] : [];
        } catch {
            return [];
        }
    });
    return [...new Set([...keys, ...added])];
}

/** What the repo has to be forbidden. Throws if it must not be touched at all, or not for this purpose. */
function overrides(folder: string, use: GitUse): { settings: Setting[]; repo?: string } {
    let place: Place | undefined;
    let programs: Setting[];
    try {
        place = placeOf(folder);
        if (!place) return { settings: [] };
        programs = programsOf(place);
    } catch {
        const repo = place?.repo ?? folder;
        suspicious.set(repo, { repo, commands: [], key: keyOf(repo, []) });
        throw new SpokenError(() => t.git.settingsUnreadable);
    }
    const { repo, common } = place;
    if (programs.length === 0) {
        suspicious.delete(repo);
        return { settings: [], repo };
    }
    // One answer counts for a repo and all its worktrees.
    const key = keyOf(common, programs);
    suspicious.set(repo, { repo: basename(common) === '.git' ? dirname(common) : repo, commands: programs.map((entry) => entry.join(' = ')), key });
    if (trusted.has(key)) return { settings: [], repo };
    if (use !== 'read') throw new SpokenError(() => t.git.trustFirst);
    // Empty means for Git: there is none. Without `required` it does not stop because of that.
    return { settings: programs.filter(([name]) => FILTER.test(name)).flatMap(([name]): Setting[] => [[name, ''], [name.replace(FILTER, 'filter.$1.required'), 'false']]), repo };
}

/** Environment for a call of Git. It wins over the settings of the repo. */
export function gitEnvironment(folder: string | undefined, use: GitUse = 'read'): Record<string, string> {
    const { settings: own, repo } = folder ? overrides(folder, use) : { settings: [] };
    const settings = [...ALWAYS, ...(use === 'push' ? [] : [NO_HOOKS]), ...own];
    const first = Number(process.env.GIT_CONFIG_COUNT) || 0;
    return {
        ...NEVER_ASKS,
        ...(use === 'read' ? NO_NETWORK : {}),
        // Otherwise Git skips a broken `.git` folder and takes the one above, which nobody has looked at.
        ...(repo ? { GIT_CEILING_DIRECTORIES: dirname(repo) } : {}),
        GIT_CONFIG_COUNT: String(first + settings.length),
        ...Object.fromEntries(settings.flatMap(([name, value], index) => [[`GIT_CONFIG_KEY_${first + index}`, name], [`GIT_CONFIG_VALUE_${first + index}`, value]])),
    };
}
