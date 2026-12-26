import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, sep } from 'node:path';
import type { CleanupItem } from '../../shared/system.ts';
import type { Project } from '../../shared/types.ts';
import { mapLimited, run } from '../lib/run.ts';
import { findTool } from '../lib/tools.ts';
import { removeWorktree, whyKeep } from '../projects/worktrees.ts';
import { t } from '../../texts/index.ts';

const DAY = 86_400_000;
const UNUSED_DAYS = 30;
const WORTH = 100 * 1024 * 1024;
const DEPTH = 5;
const TIMEOUT = 300_000;

interface Rule {
    title: string;
    note: string;
    /** Does the folder fit? `path` starts at the project. */
    fits: (path: string) => boolean;
    /** Only in projects nobody has worked on for a long time. */
    onlyUnused?: boolean;
}

/** Only what a tool recreates by itself. Source code, databases, Docker volumes and simulator devices are never listed here. */
const RULES: Rule[] = [
    { get title() { return t.computer.turboCache; }, get note() { return t.computer.intermediateResultsOfBuilds; }, fits: (path) => /(^|\/)\.turbo\/cache$/.test(path) },
    { get title() { return t.computer.nextCache; }, get note() { return t.computer.intermediateStateOfTheDev; }, fits: (path) => /(^|\/)\.next\/(dev|cache)$/.test(path) },
    { get title() { return t.computer.rustDebugBuild; }, get note() { return t.computer.comesBackWithTheNext; }, fits: (path) => /(^|\/)target\/debug$/.test(path) },
    { title: 'node_modules', get note() { return t.computer.notUsedForDaysComes(UNUSED_DAYS); }, fits: (path) => /(^|\/)node_modules$/.test(path), onlyUnused: true },
];

interface Command {
    id: string;
    title: string;
    note: string;
    folder?: string;
    size?: () => Promise<number>;
    run: () => Promise<unknown>;
}

interface Found {
    item: CleanupItem;
    run: () => Promise<unknown>;
}

export interface CleanupContext {
    projects: Project[];
    /** When someone last worked on a project. */
    usedAt: (repo: string) => number;
    /** A server is running there or a session is working on it. */
    isActive: (repo: string) => boolean;
}

export async function sizeOf(path: string): Promise<number> {
    const output = await run('/usr/bin/du', ['-sk', path], { accept: [1], timeout: TIMEOUT }).catch(() => '');
    return Number(/^\d+/.exec(output)?.[0] ?? 0) * 1024;
}

/** Looks for matching folders without going into them, into symlinks or into other repos. */
export function findFolders(repo: string, rules: Rule[] = RULES): { path: string; rule: Rule }[] {
    const found: { path: string; rule: Rule }[] = [];
    const walk = (folder: string, inside: string, depth: number) => {
        let entries;
        try {
            entries = readdirSync(folder, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() || entry.name === '.git') continue;
            const path = join(folder, entry.name);
            const place = inside ? `${inside}/${entry.name}` : entry.name;
            const rule = rules.find((candidate) => candidate.fits(place));
            if (rule) found.push({ path, rule });
            else if (depth > 0 && entry.name !== 'node_modules' && !existsSync(join(path, '.git'))) walk(path, place, depth - 1);
        }
    };
    walk(repo, '', DEPTH);
    return found;
}

/** Deletes a folder only if it is unchanged the one that was found. */
export async function removeFolder(repo: string, path: string, rule: Rule): Promise<void> {
    const inside = path.startsWith(repo + sep) ? path.slice(repo.length + 1) : '';
    if (!inside || !rule.fits(inside) || lstatSync(path).isSymbolicLink() || realpathSync(path) !== join(realpathSync(repo), inside)) throw new Error(t.computer.thisFolderHasChangedPlease);
    await rm(path, { recursive: true, force: true });
}

/** Merged, without changes of its own and untouched for a day. */
async function finishedWorktrees({ projects, isActive, usedAt }: CleanupContext, now: number): Promise<Found[]> {
    const idle = projects.filter(({ path, worktreeOf }) => worktreeOf && !isActive(path) && now - Math.max(usedAt(path), statSync(path, { throwIfNoEntry: false })?.birthtimeMs ?? now) > DAY);
    const found = await mapLimited(idle, 4, async ({ path, name, branch }): Promise<Found | undefined> => {
        if (await whyKeep(path)) return undefined;
        const item: CleanupItem = { id: path, title: t.computer.worktree(name), note: t.computer.branchIsAlready(branch, path), size: await sizeOf(path), isWorktree: true };
        return { item, run: () => removeWorktree(path) };
    });
    return found.filter((entry) => entry !== undefined);
}

export class Cleanup {
    private readonly home: string;
    private found = new Map<string, Found>();

    constructor(home: string) {
        this.home = home;
    }

    async search(context: CleanupContext, now = Date.now()): Promise<CleanupItem[]> {
        const folders: { path: string; rule: Rule; project: Project }[] = [];
        for (const project of context.projects) {
            // Between projects, terminals and interface get their turn.
            await new Promise((resolve) => setImmediate(resolve));
            const own = findFolders(project.path).filter(({ rule }) => !rule.onlyUnused || (!context.isActive(project.path) && now - Math.max(context.usedAt(project.path), project.lastCommitAt) > UNUSED_DAYS * DAY));
            folders.push(...own.map((entry) => ({ ...entry, project })));
        }
        const fromProjects = await mapLimited(folders, 4, async ({ path, rule, project }): Promise<Found> => {
            const size = await sizeOf(path);
            const isBlocked = context.isActive(project.path);
            const item: CleanupItem = { id: path, title: `${rule.title}, ${project.name}`, note: `${rule.note}. ${path.slice(project.path.length + 1)}`, size, ...(isBlocked ? { blocked: t.computer.someoneIsWorkingHereRight(path.slice(project.path.length + 1)) } : {}) };
            return { item, run: () => removeFolder(project.path, path, rule) };
        });
        const fromWorktrees = await finishedWorktrees(context, now);
        const fromTools = await mapLimited(this.commands(), 4, async ({ id, title, note, folder, size, run: work }): Promise<Found> => ({ item: { id, title, note, size: size ? await size() : folder ? await sizeOf(folder) : 0 }, run: work }));
        const worth = [...fromProjects, ...fromTools, ...fromWorktrees].filter(({ item }) => item.isWorktree || item.size >= WORTH).sort((a, b) => b.item.size - a.item.size);
        this.found = new Map(worth.map((entry) => [entry.item.id, entry]));
        return worth.map(({ item }) => item);
    }

    /** Deletes exactly one item from the last search and says how large it was. */
    async remove(id: string, isActive: (repo: string) => boolean, projects: Project[]): Promise<number> {
        const entry = this.found.get(id);
        if (!entry) throw new Error(t.computer.thisItemIsNoLonger);
        const project = projects.find(({ path }) => id === path || id.startsWith(path + sep));
        if (project && isActive(project.path)) throw new Error(t.computer.someoneIsWorkingInRight(project.name));
        await entry.run();
        this.found.delete(id);
        return entry.item.size;
    }

    private commands(): Command[] {
        const at = (...parts: string[]) => join(this.home, ...parts);
        const empty = async (folder: string) => {
            for (const name of readdirSync(folder)) await rm(join(folder, name), { recursive: true, force: true });
        };
        const brew = findTool('brew');
        const docker = findTool('docker');
        const derived = at('Library/Developer/Xcode/DerivedData');
        const all: (Command | undefined)[] = [
            { id: 'xcode', title: 'Xcode DerivedData', note: t.computer.intermediateResultsOfXcode, folder: derived, run: () => empty(derived) },
            { id: 'gradle', title: t.computer.gradleCache, note: t.computer.androidBuildsDownloadTheirPackages, folder: at('.gradle/caches'), run: () => rm(at('.gradle/caches'), { recursive: true, force: true }) },
            { id: 'npm', title: 'npm-Cache', note: t.computer.packagesAreDownloadedAgainWhen, folder: at('.npm/_cacache'), run: () => rm(at('.npm/_cacache'), { recursive: true, force: true }) },
            brew ? { id: 'brew', title: t.computer.homebrewDownloads, note: t.computer.oldInstallationFiles, folder: at('Library/Caches/Homebrew'), run: () => run(brew, ['cleanup', '-s'], { timeout: TIMEOUT }) } : undefined,
            docker ? { id: 'docker', title: t.computer.dockerBuildCache, note: t.computer.onlyIntermediateStepsOfImage, size: () => dockerCache(docker), run: () => run(docker, ['builder', 'prune', '-af'], { timeout: TIMEOUT }) } : undefined,
        ];
        return all.filter((command) => command !== undefined).filter(({ folder }) => !folder || (existsSync(folder) && statSync(folder).isDirectory()));
    }
}

const UNITS: Record<string, number> = { B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };

export function parseDockerSize(output: string): number {
    const [, amount, unit] = /"Reclaimable":"([\d.]+)\s*([kKMGT]?B)/.exec(output.split('\n').find((line) => line.includes('Build Cache')) ?? '') ?? [];
    return Math.round(Number(amount ?? 0) * (UNITS[unit ?? 'B'] ?? 1));
}

const dockerCache = async (docker: string) => parseDockerSize(await run(docker, ['system', 'df', '--format', '{{json .}}'], { timeout: 30_000 }).catch(() => ''));

