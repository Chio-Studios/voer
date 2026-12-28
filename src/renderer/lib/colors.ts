import { isProjectColor, type ProjectColor } from '../../shared/project-color.ts';
import type { Snapshot } from '../../shared/types.ts';
import { t } from '../../texts/index.ts';

export const colorNames = (): Record<ProjectColor, string> => ({ red: t.lib.red2, orange: t.lib.orange, yellow: t.lib.yellow, green: t.lib.green2, teal: t.lib.teal, blue: t.lib.blue, violet: t.lib.violet, pink: t.lib.pink });

/** Order in which colors are assigned. Neighbors are far apart. */
const SPREAD = ['blue', 'orange', 'violet', 'teal', 'pink', 'yellow', 'red', 'green'];
const KEY = 'project-seats';
let seats: Record<string, string> | undefined;

function loadSeats(): Record<string, string> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return typeof saved === 'object' && saved !== null ? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, string] => SPREAD.includes(String(entry[1])))) : {};
    } catch {
        return {};
    }
}

/** Gives every new project the least used color, the latest first. What has been assigned stays. */
export function assignSeats(known: Record<string, string>, projects: Pick<Snapshot['projects'][number], 'path' | 'lastCommitAt' | 'worktreeOf'>[]): Record<string, string> {
    const next = { ...known };
    const used = (color: string) => Object.values(next).filter((entry) => entry === color).length;
    for (const { path } of projects.filter((project) => !project.worktreeOf && !next[project.path]).sort((a, b) => b.lastCommitAt - a.lastCommitAt)) next[path] = SPREAD.toSorted((a, b) => used(a) - used(b))[0] ?? 'blue';
    return next;
}

function automatic(projects: Snapshot['projects'], path: string): string | undefined {
    seats ??= loadSeats();
    if (!seats[path] && projects.some((project) => project.path === path && !project.worktreeOf)) {
        seats = assignSeats(seats, projects);
        localStorage.setItem(KEY, JSON.stringify(seats));
    }
    return seats[path];
}

type Colored = Pick<Snapshot, 'projects' | 'settings'>;

/** What the person has chosen. What is stored with the project counts first, then the settings; a worktree follows its main project. */
export function chosenColor({ projects, settings }: Colored, path: string): string | undefined {
    const project = projects.find((entry) => entry.path === path);
    return project?.color ?? settings.projectColors[path] ?? (project?.worktreeOf ? settings.projectColors[project.worktreeOf] : undefined);
}

/** CSS color of a project. */
export function projectColor(data: Colored, path: string | undefined): string | undefined {
    if (!path) return undefined;
    const chosen = chosenColor(data, path);
    // Every session starts in the start folder, a color for it would not distinguish anything.
    if (path === data.settings.workspace && !chosen) return undefined;
    const key = chosen ?? automatic(data.projects, data.projects.find((project) => project.path === path)?.worktreeOf ?? path);
    return isProjectColor(key) ? `var(--project-${key})` : undefined;
}
