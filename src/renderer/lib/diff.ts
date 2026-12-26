import { t } from '../../texts/index.ts';

export interface DiffLine {
    kind: 'hunk' | 'add' | 'remove' | 'same';
    text: string;
    oldLine?: number;
    newLine?: number;
    /** The changed part of a line, if it has a counterpart. */
    mark?: [number, number];
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;

function changedPart(a: string, b: string): [number, number, number] | undefined {
    let start = 0;
    while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
    let end = 0;
    while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    const shared = start + end;
    return shared < Math.max(a.length, b.length) * 0.3 ? undefined : [start, a.length - end, b.length - end];
}

function markPairs(lines: DiffLine[]): void {
    for (let index = 0; index < lines.length; index++) {
        if (lines[index]?.kind !== 'remove') continue;
        let removed = index;
        while (lines[removed]?.kind === 'remove') removed++;
        let added = removed;
        while (lines[added]?.kind === 'add') added++;
        const pairs = removed - index;
        if (pairs === added - removed) {
            for (let step = 0; step < pairs; step++) {
                const before = lines[index + step];
                const after = lines[removed + step];
                const part = before && after && changedPart(before.text, after.text);
                if (!part) continue;
                before.mark = [part[0], part[1]];
                after.mark = [part[0], part[2]];
            }
        }
        index = added - 1;
    }
}

export function parsePatch(patch: string): DiffLine[] {
    const lines: DiffLine[] = [];
    let oldLine = 0;
    let newLine = 0;
    let inside = false;
    for (const line of patch.replace(/\n$/, '').split('\n')) {
        const hunk = HUNK.exec(line);
        if (hunk) {
            inside = true;
            oldLine = Number(hunk[1]);
            newLine = Number(hunk[2]);
            lines.push({ kind: 'hunk', text: (hunk[3] ?? '').trim() });
        } else if (inside && line[0] === '+') lines.push({ kind: 'add', text: line.slice(1), newLine: newLine++ });
        else if (inside && line[0] === '-') lines.push({ kind: 'remove', text: line.slice(1), oldLine: oldLine++ });
        else if (inside && line[0] !== '\\') lines.push({ kind: 'same', text: line.slice(1), oldLine: oldLine++, newLine: newLine++ });
    }
    markPairs(lines);
    return lines;
}

export interface ReviewComment {
    id: string;
    path: string;
    line: number;
    code: string;
    text: string;
}

export function reviewText(repo: string, comments: ReviewComment[]): string {
    const intro = comments.length === 1 ? t.lib.myCommentOnTheDiff : t.lib.myCommentsOnTheDiff(comments.length);
    const entries = comments.map(({ path, line, code, text }) => `- ${path}:${line} (\`${code.trim().slice(0, 120)}\`)\n  ${text}`);
    return `${intro} in ${repo}:\n${entries.join('\n')}`;
}
