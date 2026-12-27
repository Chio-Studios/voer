import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { system } from '../../shared/platform.ts';
import { isFields, textOf } from '../lib/fields.ts';
import { readJson } from '../lib/json-file.ts';

const LAUNCHER = 'UnrealEngineLauncher/LauncherInstalled.dat';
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

export function unrealVersions({ list, folder } = places()): string[] {
    const saved = readJson(list);
    const installed = isFields(saved) && Array.isArray(saved.InstallationList) ? saved.InstallationList.filter(isFields).filter((entry) => existsSync(textOf(entry.InstallLocation))).map((entry) => textOf(entry.AppName)) : [];
    const found = [...installed, ...namesIn(folder)].flatMap((name) => VERSION.exec(name)?.[1] ?? []);
    return [...new Set(found)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export const isUnrealProject = (folder: string) => namesIn(folder).some((name) => name.endsWith('.uproject'));
