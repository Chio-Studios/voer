import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isFields } from './fields.ts';

export function readJson(path: string): unknown {
    try {
        return JSON.parse(readFileSync(path, 'utf8'));
    } catch {
        return undefined;
    }
}

export function writeJson(path: string, value: unknown): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2));
    try {
        renameSync(`${path}.tmp`, path);
    } catch (error) {
        // On Windows a file cannot be replaced while someone else, such as a virus scanner, has it open.
        if (!isFields(error) || (error.code !== 'EPERM' && error.code !== 'EACCES' && error.code !== 'EBUSY')) throw error;
        copyFileSync(`${path}.tmp`, path);
    }
}
