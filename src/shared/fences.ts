/** Code blocks of a message. An outer block with more ticks may contain inner ones. */
export function fencedBlocks(text: string): { language: string; text: string }[] {
    const found: { language: string; text: string }[] = [];
    let open: { fence: string; language: string; lines: string[] } | undefined;
    for (const line of text.split('\n')) {
        const fence = /^\s{0,3}(`{3,})\s*(\S*)\s*$/.exec(line);
        if (!open && fence) open = { fence: fence[1] ?? '', language: fence[2] ?? '', lines: [] };
        else if (open && fence && !fence[2] && (fence[1] ?? '').length >= open.fence.length) {
            found.push({ language: open.language, text: open.lines.join('\n').trim() });
            open = undefined;
        } else open?.lines.push(line);
    }
    return found;
}
