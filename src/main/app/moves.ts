import { existsSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { areaOf } from '../../shared/preview-area.ts';
import { movedThrough, movedValue, type Move } from '../../shared/moves.ts';
import { isFields } from '../lib/fields.ts';
import { movedTrust } from '../lib/git-guard.ts';
import { readJson, writeJson } from '../lib/json-file.ts';

/** Written by whoever moves project folders while the app is closed. Stays, because old transcripts name the old paths forever. */
const FILE = 'moves.json';
/** Encrypted, or the list itself. */
const LEFT = new Set([FILE, 'secrets.json']);

interface Saved {
    rounds: Move[][];
    /** How many of them the data folder already knows. */
    applied: number;
}

const isMove = (value: unknown): value is Move => isFields(value) && [value.from, value.to].every((path) => typeof path === 'string' && path.startsWith('/') && path.length > 1 && !path.endsWith('/'));

function readMoves(data: string): Saved {
    const saved = readJson(join(data, FILE));
    if (!isFields(saved) || !Array.isArray(saved.rounds)) return { rounds: [], applied: 0 };
    const rounds = saved.rounds.map((round) => (Array.isArray(round) ? round.filter(isMove) : []));
    return { rounds, applied: typeof saved.applied === 'number' ? Math.max(0, Math.min(saved.applied, rounds.length)) : 0 };
}

/** Notes down that folders have moved. The app rewrites what it remembers at its next start. */
export function addMoves(data: string, moves: Move[]): void {
    const { rounds, applied } = readMoves(data);
    writeJson(join(data, FILE), { rounds: [...rounds, moves.filter(isMove)], applied });
}

let known: Move[][] = [];

/** Where a folder from an old transcript is today. */
export const currentPath = (path: string): string => (known.length === 0 ? path : movedThrough(path, known));

export const knownMoves = (): Move[][] => known;

/** People and commands also write paths with `~`. */
const withHome = (moves: Move[], home: string): Move[] =>
    moves.flatMap((move) => {
        const short = (path: string) => (path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : undefined);
        const [from, to] = [short(move.from), short(move.to)];
        return from && to ? [move, { from, to }] : [move];
    });

/** The sign-ins of the preview are in a folder whose name comes from the path of the project. */
function moveAreas(data: string, moves: Move[]): void {
    const folder = (path: string) => join(data, 'Partitions', areaOf(path).replace('persist:', ''));
    for (const { from, to } of moves) if (existsSync(folder(from)) && !existsSync(folder(to))) renameSync(folder(from), folder(to));
}

/** Only reads which folders have moved. */
export function loadMoves(data: string, home: string): Saved {
    const saved = readMoves(data);
    known = saved.rounds.map((round) => withHome(round, home));
    return saved;
}

/**
 * Rewrites everything remembered in the data folder: settings with colors, folders and trusted repos, windows, approvals, hints and
 * watches. Has to run before anything is read from there. The interface does the same with its own storage, see `preload`.
 */
export function applyMoves(data: string, home: string): void {
    const { rounds, applied } = loadMoves(data, home);
    if (applied === rounds.length) return;
    for (let index = applied; index < rounds.length; index++) {
        const moves = rounds[index] ?? [];
        for (const name of readdirSync(data)) {
            if (!name.endsWith('.json') || LEFT.has(name)) continue;
            const before = readJson(join(data, name));
            if (before === undefined) continue;
            const after = movedValue(before, known[index] ?? []);
            if (name === 'settings.json' && isFields(after) && Array.isArray(after.trustedRepos)) after.trustedRepos = movedTrust(after.trustedRepos.map(String), moves);
            if (JSON.stringify(after) !== JSON.stringify(before)) writeJson(join(data, name), after);
        }
        moveAreas(data, moves);
        writeJson(join(data, FILE), { rounds, applied: index + 1 });
    }
}
