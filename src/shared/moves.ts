/** A folder that is somewhere else now. Both are full paths without a slash at the end. */
export interface Move {
    from: string;
    to: string;
}

const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/**
 * Rewrites every mention of a moved folder, also inside longer text. One pass, the longest path wins, so that nothing moves twice.
 * `/a/shop` is not meant by `/a/shop-old`, `/a/shop.bak` or `/b/a/shop`.
 */
export function movedText(text: string, moves: Move[]): string {
    const targets = new Map(moves.filter(({ from, to }) => from && from !== to).map(({ from, to }) => [from, to]));
    if (targets.size === 0) return text;
    const any = [...targets.keys()].sort((a, b) => b.length - a.length).map(literal).join('|');
    return text.replace(new RegExp(`(?<![\\p{L}\\p{N}_.-])(?:${any})(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}_])`, 'gu'), (found) => targets.get(found) ?? found);
}

/** The same for everything in a saved value, keys included. */
export function movedValue(value: unknown, moves: Move[]): unknown {
    if (typeof value === 'string') return movedText(value, moves);
    if (Array.isArray(value)) return value.map((entry) => movedValue(entry, moves));
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [movedText(key, moves), movedValue(entry, moves)]));
}

/** One move after the other in the order they happened, because a folder can also move back. */
export const movedThrough = (text: string, rounds: Move[][]): string => rounds.reduce(movedText, text);
