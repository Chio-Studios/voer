interface ListItem {
    text: string;
    /** Indented points below, one level deep. */
    children: string[];
}

export type Block = { kind: 'heading'; level: number; text: string } | { kind: 'code'; text: string } | { kind: 'list'; ordered: boolean; start: number; items: ListItem[] } | { kind: 'table'; rows: string[][] } | { kind: 'quote' | 'text'; text: string };

const ITEM = /^\s*(?:[-*]|\d+\.)\s+(.*)$/;
const indentOf = (line: string) => line.length - line.trimStart().length;
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());

export function parseBlocks(source: string): Block[] {
    const lines = source.replace(/^---\n[\s\S]*?\n---\n?/, '').split('\n');
    const blocks: Block[] = [];
    let index = 0;
    const take = (matches: (line: string) => boolean) => {
        const taken: string[] = [];
        while (index < lines.length && matches(lines[index] ?? '')) taken.push(lines[index++] ?? '');
        return taken;
    };
    while (index < lines.length) {
        const line = lines[index] ?? '';
        const heading = /^(#{1,6})\s+(.*)$/.exec(line);
        if (!line.trim()) index++;
        else if (line.startsWith('```')) {
            index++;
            const code = take((next) => !next.startsWith('```'));
            index++;
            blocks.push({ kind: 'code', text: code.join('\n') });
        } else if (heading) {
            index++;
            blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' });
        } else if (line.trimStart().startsWith('|')) {
            const rows = take((next) => next.trimStart().startsWith('|')).map(cells);
            blocks.push({ kind: 'table', rows: rows.filter((row) => !row.every((cell) => /^:?-+:?$/.test(cell))) });
        } else if (ITEM.test(line)) {
            const items: ListItem[] = [];
            const depth = indentOf(line);
            for (const next of take((entry) => ITEM.test(entry) || /^\s{2,}\S/.test(entry))) {
                const words = ITEM.exec(next)?.[1];
                const last = items.at(-1);
                if (words !== undefined && last && indentOf(next) > depth) last.children.push(words);
                else if (words !== undefined) items.push({ text: words, children: [] });
                else if (last?.children.length) last.children.push(`${last.children.pop()} ${next.trim()}`);
                else if (last) last.text += ` ${next.trim()}`;
            }
            blocks.push({ kind: 'list', ordered: /^\s*\d/.test(line), start: Number(/^\s*(\d+)/.exec(line)?.[1] ?? 1), items });
        } else if (line.startsWith('>')) blocks.push({ kind: 'quote', text: take((next) => next.startsWith('>')).map((next) => next.replace(/^>\s?/, '')).join('\n') });
        else {
            const first = lines[index++] ?? '';
            blocks.push({ kind: 'text', text: [first, ...take((next) => !!next.trim() && !/^(#{1,6}\s|```|>|\s*\|)/.test(next) && !ITEM.test(next))].join('\n') });
        }
    }
    return blocks;
}
