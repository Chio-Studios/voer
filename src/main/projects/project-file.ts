import { accessSync, closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isProjectColor, type ProjectColor } from '../../shared/project-color.ts';
import type { Project } from '../../shared/types.ts';
import { isFields, type Fields } from '../lib/fields.ts';
import { run } from '../lib/run.ts';
import { excludeHere } from './exclude.ts';

/** What the person has chosen for a project, in its main folder. It never belongs into Git. */
export const PROJECT_FILE = '.voer.json';
const LARGEST = 64 * 1024;

/** `undefined`: there is one, but it cannot be used and must not be touched. The file comes with the project, so nothing in it is trusted. */
function readFields(main: string): Fields | undefined {
    const path = join(main, PROJECT_FILE);
    const found = lstatSync(path, { throwIfNoEntry: false });
    if (!found) return {};
    if (!found.isFile()) return undefined;
    // It could have become a link in the meantime. Windows does not know these two.
    const handle = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const now = fstatSync(handle);
        if (!now.isFile() || now.size > LARGEST) return undefined;
        const value: unknown = JSON.parse(readFileSync(handle, 'utf8'));
        return isFields(value) ? value : undefined;
    } finally {
        closeSync(handle);
    }
}

function usableFields(main: string): Fields | undefined {
    try {
        return readFields(main);
    } catch {
        return undefined;
    }
}

export function readProjectColor(main: string): ProjectColor | undefined {
    const color = usableFields(main)?.color;
    return isProjectColor(color) ? color : undefined;
}

/** The same project with the color that is stored right now. */
export function withStoredColor({ color: _old, ...project }: Project): Project {
    const color = readProjectColor(project.worktreeOf ?? project.path);
    return { ...project, ...(color ? { color } : {}) };
}

function replace(path: string, fields: Fields): void {
    const beside = `${path}.${randomUUID()}.tmp`;
    try {
        writeFileSync(beside, `${JSON.stringify(fields, null, 2)}\n`, { flag: 'wx' });
        renameSync(beside, path);
    } finally {
        rmSync(beside, { force: true });
    }
}

const isInGit = (main: string) => run('git', ['ls-files', '--error-unmatch', '--', PROJECT_FILE], { cwd: main }).then(() => true, () => false);

/** Only after a click of the person. Without a color it is automatic again. `false`: nothing was written, it has to be remembered elsewhere. */
export async function writeProjectColor(main: string, color: ProjectColor | undefined): Promise<boolean> {
    const path = join(main, PROJECT_FILE);
    try {
        if (!usableFields(main)) return false;
        // If the project has it in Git on purpose, it stays there: neither excluded nor deleted.
        const isShared = await isInGit(main);
        if (color && !isShared && !(await excludeHere(main, PROJECT_FILE))) return false;
        const fields = usableFields(main);
        if (!fields) return false;
        const isThere = lstatSync(path, { throwIfNoEntry: false }) !== undefined;
        if (isThere) accessSync(path, constants.W_OK);
        const { color: _old, ...others } = fields;
        if (color) replace(path, { ...fields, color });
        else if (isThere && !isShared && Object.keys(others).length === 0) unlinkSync(path);
        else if (isThere) replace(path, others);
        return true;
    } catch {
        return false;
    }
}
