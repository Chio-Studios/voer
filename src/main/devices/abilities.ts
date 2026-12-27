import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { system } from '../../shared/platform.ts';
import { isFields, textOf } from '../lib/fields.ts';
import { readJson } from '../lib/json-file.ts';

const LAUNCHER = 'UnrealEngineLauncher/LauncherInstalled.dat';
const FRESH = 120_000;
const VERSION = /^UE_(\d+\.\d+)$/;

/** The list of the Epic launcher knows every drive, the usual folder also what came without it. */
const places = () =>
    system() === 'windows'
        ? { list: join(process.env.ProgramData ?? 'C:\\ProgramData', 'Epic', LAUNCHER), folder: join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Epic Games') }
        : { list: join(homedir(), 'Library/Application Support/Epic', LAUNCHER), folder: '/Users/Shared/Epic Games' };

const namesIn = (folder: string): string[] => {
    try {
        return readdirSync(folder);
    } catch {
        return [];
    }
};

/** Asked with every change, looked up only now and then: something may have been installed or created since. */
function nowAndThen<T>(read: (key: string) => T): (key: string) => T {
    const known = new Map<string, { value: T; at: number }>();
    return (key) => {
        const last = known.get(key);
        if (last && Date.now() - last.at < FRESH) return last.value;
        const value = read(key);
        known.set(key, { value, at: Date.now() });
        return value;
    };
}

export function findUnreal({ list, folder } = places()): string[] {
    const saved = readJson(list);
    const installed = isFields(saved) && Array.isArray(saved.InstallationList) ? saved.InstallationList.filter(isFields).filter((entry) => existsSync(textOf(entry.InstallLocation))).map((entry) => textOf(entry.AppName)) : [];
    const found = [...installed, ...namesIn(folder)].flatMap((name) => VERSION.exec(name)?.[1] ?? []);
    return [...new Set(found)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export const hasUnrealProject = (folder: string) => namesIn(folder).some((name) => name.endsWith('.uproject'));

const versions = nowAndThen(() => findUnreal());
export const unrealVersions = () => versions('');
export const isUnrealProject = nowAndThen(hasUnrealProject);
