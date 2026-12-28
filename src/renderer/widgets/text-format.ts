export type TextFormat = 'big' | 'middle' | 'small' | 'bold' | 'list';

/** What replaces which part of the text, and what is selected afterwards. */
export interface TextEdit {
    from: number;
    to: number;
    insert: string;
    selection: [from: number, to: number];
}

const HEADING = /^\s*#{1,6}\s+/;
const POINT = /^\s*(?:[-*]|\d+\.)\s+(?:\[[ xX]\]\s+)?/;
const PREFIX: Record<Exclude<TextFormat, 'bold'>, string> = { big: '# ', middle: '## ', small: '### ', list: '- ' };
const starsIn = (words: string) => words.split('**').length - 1;
const isBold = (words: string) => words.length > 4 && words.startsWith('**') && words.endsWith('**') && starsIn(words.slice(2, -2)) === 0;
/** Bold words inside would otherwise turn around. */
const bold = (words: string) => `**${words.replaceAll('**', '')}**`;
const startOf = (line: string) => HEADING.exec(line)?.[0] ?? POINT.exec(line)?.[0] ?? '';

/** Changes only the lines that have words. If all of them already look like this, they become normal again. */
function eachLine(lines: string[], isSo: (line: string) => boolean, on: (line: string) => string, off: (line: string) => string): string[] {
    const full = lines.length === 1 ? lines : lines.filter((line) => line.trim());
    const isOff = full.every(isSo);
    return lines.map((line) => (full.includes(line) ? (isOff ? off(line) : isSo(line) ? line : on(line)) : line));
}

function boldLine(line: string): [start: string, words: string, rest: string] {
    const start = startOf(line);
    const words = line.slice(start.length).trimEnd();
    return [start, words, line.slice(start.length + words.length)];
}

/** Only part of a line. `undefined` if the whole line is meant, also when the selection begins or ends within bold words. */
function boldPart(text: string, lineStart: number, start: number, end: number): TextEdit | undefined {
    const words = text.slice(start, end);
    if (!words.trim() || words.includes('\n')) return undefined;
    const line = text.slice(lineStart).split('\n', 1)[0] ?? '';
    // “# ” and “- ” have to stay in front of the stars.
    const left = Math.max(start + words.length - words.trimStart().length, lineStart + startOf(line).length);
    const right = end - (words.length - words.trimEnd().length);
    if (left >= right) return undefined;
    const inner = text.slice(left, right);
    if (isBold(inner)) return { from: left, to: right, insert: inner.slice(2, -2), selection: [left, right - 4] };
    const isWithin = starsIn(text.slice(lineStart, left)) % 2 === 1;
    if (isWithin && starsIn(inner) === 0 && text.slice(left - 2, left) === '**' && text.slice(right, right + 2) === '**') return { from: left - 2, to: right + 2, insert: inner, selection: [left - 2, right - 2] };
    if (isWithin || starsIn(inner) % 2 === 1) return undefined;
    const insert = bold(inner);
    return { from: left, to: right, insert, selection: [left + 2, left + insert.length - 2] };
}

export function formatText(text: string, start: number, end: number, format: TextFormat): TextEdit {
    const from = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
    if (format === 'bold') {
        const part = boldPart(text, from, start, end);
        if (part) return part;
    }
    // A selection that ends right behind a line break does not mean the next line.
    const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
    const next = text.indexOf('\n', last);
    const to = next < 0 ? text.length : next;
    const lines = text.slice(from, to).split('\n');
    const change = (line: string, to: (words: string) => string) => {
        const [head, inner, rest] = boldLine(line);
        return `${head}${to(inner)}${rest}`;
    };
    const changed =
        format === 'bold'
            ? eachLine(lines, (line) => isBold(boldLine(line)[1]), (line) => (boldLine(line)[1] ? change(line, bold) : line), (line) => change(line, (inner) => inner.slice(2, -2)))
            : eachLine(
                  lines,
                  (line) => (format === 'list' ? POINT.test(line) : line.startsWith(PREFIX[format])),
                  (line) => PREFIX[format] + line.slice(startOf(line).length),
                  (line) => line.slice(startOf(line).length),
              );
    const insert = changed.join('\n');
    return { from, to, insert, selection: start === end ? [from + insert.length, from + insert.length] : [from, from + insert.length] };
}
