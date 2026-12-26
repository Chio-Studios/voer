import type { Project } from './types.ts';

/** All previews together, also the area from before they were separated. */
export const SHARED_AREA = 'persist:preview';
/** The master and sessions without a project. */
const NO_PROJECT = `${SHARED_AREA}-no-project`;

function hash(text: string, seed: number): string {
    let value = seed;
    for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193) >>> 0;
    return value.toString(16).padStart(8, '0');
}

/** The area of a project, by the path of its main folder. */
export const areaOf = (main: string): string => `${SHARED_AREA}-${hash(main, 0x811c9dc5)}${hash(main, 0x1b873593)}`;

/** The storage for sign-ins and cookies. Worktrees use that of their main folder. `home` is the project's path, empty without one. */
export function previewArea(home: string, projects: Pick<Project, 'path' | 'worktreeOf'>[], isSeparate: boolean): string {
    if (!isSeparate) return SHARED_AREA;
    if (!home) return NO_PROJECT;
    const main = projects.find((project) => project.path === home)?.worktreeOf ?? home;
    return areaOf(main);
}

/** Only these get a web page at all, and only with the rules for foreign pages. */
export const isPreviewArea = (name: string): boolean => name === SHARED_AREA || name === NO_PROJECT || /^persist:preview-[0-9a-f]{16}$/.test(name);
