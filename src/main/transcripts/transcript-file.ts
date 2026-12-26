import { closeSync, openSync, readSync, statSync } from 'node:fs';
import type { LineRange, TranscriptParser } from './transcript-parser.ts';

const CHUNK = 4 * 1024 * 1024;
const NEWLINE = 0x0a;
/** Longer lines are images; they don't count for the overview. */
const LONG_LINE = 400_000;

/** Reads all complete lines from `from` on and returns how far it has read. */
export function readLines(path: string, from: number, onLine: (line: string, range: LineRange) => void, skipLong: boolean): number {
    const file = openSync(path, 'r');
    try {
        const size = statSync(path).size;
        let position = from;
        let rest = Buffer.alloc(0);
        let done = from;
        while (position < size) {
            const chunk = Buffer.allocUnsafe(Math.min(CHUNK, size - position));
            const count = readSync(file, chunk, 0, chunk.length, position);
            if (count === 0) break;
            position += count;
            const data = rest.length ? Buffer.concat([rest, chunk.subarray(0, count)]) : chunk.subarray(0, count);
            let start = 0;
            for (let end = data.indexOf(NEWLINE, start); end !== -1; end = data.indexOf(NEWLINE, start)) {
                const length = end - start;
                if (length > 0 && !(skipLong && length > LONG_LINE)) onLine(data.toString('utf8', start, end), { offset: done, length });
                done += length + 1;
                start = end + 1;
            }
            rest = Buffer.from(data.subarray(start));
        }
        return done;
    } finally {
        closeSync(file);
    }
}

export function readRange(path: string, { offset, length }: LineRange): string {
    const file = openSync(path, 'r');
    try {
        const data = Buffer.allocUnsafe(length);
        const count = readSync(file, data, 0, length, offset);
        return data.toString('utf8', 0, count);
    } finally {
        closeSync(file);
    }
}

export function feedFile(parser: TranscriptParser, path: string, from: number, skipLong: boolean): number {
    return readLines(path, from, (line, range) => parser.feed(line, range), skipLong);
}
