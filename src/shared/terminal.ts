export interface TerminalSize {
    cols: number;
    rows: number;
}

const ANSWERS = /\x1b[\]P_][\s\S]*?(?:\x07|\x1b\\)|\x1b\[(?:[IO]|[?>][\d;]*[a-z$]+|[\d;]*[Rnct])/g;
const MOUSE = /\x1b\[<[\d;]*[Mm]/g;

/** xterm answers queries by itself and reports the focus. Two terminals on the same shell would do so twice. */
export const withoutAnswers = (data: string) => data.replace(ANSWERS, '');

/** What xterm reports by itself is not typing: focus, mouse and answers to queries from Claude Code. */
export const isTyping = (data: string) => withoutAnswers(data).replace(MOUSE, '') !== '';

/** Cuts text into pieces without tearing a character apart. */
export function pieces(text: string, most: number): string[] {
    const found: string[] = [];
    for (let from = 0; from < text.length; ) {
        const code = text.charCodeAt(from + most - 1);
        const to = from + (code >= 0xd800 && code < 0xdc00 ? most - 1 : most);
        found.push(text.slice(from, to));
        from = to;
    }
    return found;
}
