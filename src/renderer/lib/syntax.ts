import type { DiffLine } from './diff.ts';

export type TokenKind = 'keyword' | 'string' | 'number' | 'comment' | 'call' | 'type' | 'constant' | 'tag' | 'attribute' | 'plain';

export interface Token {
    kind: TokenKind;
    text: string;
}

interface Language {
    /** The order decides: what matches first counts. Every expression is anchored at the position. */
    rules: [TokenKind, RegExp][];
    keywords: Set<string>;
    /** Multi-line: what it starts with, what it ends with. */
    blocks: [kind: TokenKind, open: string, close: string][];
}

const words = (text: string) => new Set(text.split(' '));
const SCRIPT = words('abstract any as async await boolean break case catch class const constructor continue debugger declare default delete do else enum export extends false finally for from function get if implements import in infer instanceof interface is keyof let namespace never new null number object of override private protected public readonly return satisfies set static string super switch symbol this throw true try type typeof undefined unknown var void while with yield');
const SYSTEMS = words('abstract as async await bool boolean break byte case catch char class companion const continue data default defer do double else enum extends extension false final finally float fn for foreach fun func function guard if impl implements import in init inout int interface internal is let long match mod mut namespace new nil null object open override package private protected protocol public pub record return sealed self short static string struct super switch template this throw throws trait true try type typealias typedef typename union unsafe use using val var virtual void when where while');
const PYTHON = words('and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield');
const SHELL = words('case do done elif else esac exit export fi for function if in local return set shift source then unset until while');
const SQL = words('add all alter and as asc begin between by cascade case check column commit constraint create cross default delete desc distinct drop else end exists foreign from full group having if in index inner insert into is join key left like limit not null offset on or order outer primary references returning right rollback select set table then union unique update values when where with');

const STRING: [TokenKind, RegExp] = ['string', /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?/y];
const NUMBER: [TokenKind, RegExp] = ['number', /\b(?:0x[\da-f_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)n?\b/iy];
const CODE: [TokenKind, RegExp][] = [
    ['comment', /\/\/.*/y],
    STRING,
    NUMBER,
    ['attribute', /@[\w.]+/y],
    ['constant', /\b[A-Z][A-Z\d_]{2,}\b/y],
    ['type', /\b[A-Z]\w*/y],
    ['call', /[a-z_$][\w$]*(?=\s*(?:<[\w\s,.[\]]*>)?\()/iy],
];
const HASH: [TokenKind, RegExp] = ['comment', /(?<=^|\s)#.*/y];
const BLOCK: Language['blocks'][number] = ['comment', '/*', '*/'];

const code = (keywords: Set<string>, more: Partial<Language> = {}): Language => ({ rules: CODE, keywords, blocks: [BLOCK], ...more });
const script = code(SCRIPT, { rules: [['tag', /<\/?[A-Za-z][\w.]*(?=[\s/>]|$)|(?<=[\w"'}\]])\/>/y], ['attribute', /\b[a-zA-Z-]+(?==["{])/y], ...CODE], blocks: [BLOCK, ['string', '`', '`']] });
const python = code(PYTHON, { rules: [HASH, ...CODE.slice(1)], blocks: [['string', '"""', '"""']] });
const markup: Language = { rules: [['tag', /<\/?[\w:-]+|\/?>/y], ['attribute', /[\w:@.-]+(?==)/y], STRING], keywords: new Set(), blocks: [['comment', '<!--', '-->']] };
const styles: Language = { rules: [['comment', /\/\/.*/y], STRING, ['constant', /#[\da-f]{3,8}\b/iy], ['number', /-?\b\d*\.?\d+(?:%|[a-z]+)?/iy], ['keyword', /[@!][\w-]+/y], ['attribute', /--[\w-]+|[\w-]+(?=\s*:)/y], ['call', /[\w-]+(?=\()/y], ['type', /[.#&][\w-]+/y]], keywords: new Set(), blocks: [BLOCK] };
const data: Language = { rules: [['attribute', /"(?:[^"\\]|\\.)*"(?=\s*:)/y], ['comment', /\/\/.*/y], STRING, NUMBER], keywords: words('true false null'), blocks: [BLOCK] };
const config: Language = { rules: [HASH, ['attribute', /[\w./-]+(?=\s*[:=])/y], ['tag', /^\s*\[.*\]/y], STRING, NUMBER], keywords: words('true false null yes no on off'), blocks: [] };
const shell: Language = { rules: [HASH, STRING, ['constant', /\$\{?[\w@#?*!-]+\}?/y], ['attribute', /(?<=\s)--?[\w-]+/y], NUMBER], keywords: SHELL, blocks: [] };
const sql = code(SQL, { rules: [['comment', /--.*/y], ...CODE.slice(1, 3)] });
const prose: Language = { rules: [['keyword', /^#{1,6} .*/y], ['string', /`[^`]*`/y], ['constant', /\*\*[^*]+\*\*/y], ['call', /\[[^\]]*\]\([^)]*\)/y], ['tag', /^\s*(?:[-*+]|\d+\.)(?= )/y]], keywords: new Set(), blocks: [] };

const LANGUAGES: [RegExp, Language][] = [
    [/\.(?:[cm]?[jt]sx?)$/, script],
    [/\.(?:json|jsonc|webmanifest)$/, data],
    [/\.(?:css|scss|less)$/, styles],
    [/\.(?:html?|xml|svg|vue|svelte|plist|storyboard)$/, markup],
    [/\.py$/, python],
    [/\.(?:sh|zsh|bash|command)$|(?:^|\/)(?:Dockerfile|Makefile)[^/]*$/, shell],
    [/\.(?:ya?ml|toml|ini|conf|properties)$|(?:^|\/)\.(?:env|gitignore|npmrc)[^/]*$/, config],
    [/\.sql$/, sql],
    [/\.mdx?$/, prose],
    [/\.(?:swift|kts?|java|rs|go|c|cc|cpp|h|hpp|cs|dart|php|m|gradle|groovy|scala)$/, code(SYSTEMS)],
];

export const languageOf = (path: string): Language | undefined => LANGUAGES.find(([pattern]) => pattern.test(path))?.[1];

/** Splits a line. `open` is the block still open from the previous line. */
function tokenize(text: string, language: Language, open: number): { tokens: Token[]; open: number } {
    const tokens: Token[] = [];
    let current = open;
    let at = 0;
    const push = (kind: TokenKind, end: number) => {
        const last = tokens.at(-1);
        if (last?.kind === kind) last.text += text.slice(at, end);
        else if (end > at) tokens.push({ kind, text: text.slice(at, end) });
        at = end;
    };
    while (at < text.length) {
        const block = language.blocks[current];
        if (block) {
            const end = text.indexOf(block[2], at);
            push(block[0], end < 0 ? text.length : end + block[2].length);
            if (end < 0) break;
            current = -1;
            continue;
        }
        const starting = language.blocks.findIndex(([, start]) => text.startsWith(start, at));
        const begun = language.blocks[starting];
        if (begun) {
            push(begun[0], at + begun[1].length);
            current = starting;
            continue;
        }
        const word = /[A-Za-z_$][\w$]*/y;
        word.lastIndex = at;
        const name = word.exec(text)?.[0] ?? '';
        const isMember = text[at - 1] === '.';
        if (name && !isMember && (language.keywords.has(name) || (language === sql && language.keywords.has(name.toLowerCase())))) {
            push('keyword', at + name.length);
            continue;
        }
        const rule = language.rules.find(([, pattern]) => {
            pattern.lastIndex = at;
            return pattern.test(text) && pattern.lastIndex > at;
        });
        if (rule) push(rule[0], rule[1].lastIndex);
        else push('plain', at + (name.length || 1));
    }
    return { tokens, open: current };
}

/** Colors a whole diff. Old and new side run separately, otherwise a deleted comment colors the rest. */
export function highlight(lines: DiffLine[], path: string): Token[][] {
    const language = languageOf(path);
    if (!language) return lines.map(({ text }) => [{ kind: 'plain', text }]);
    let [before, after] = [-1, -1];
    return lines.map(({ kind, text }) => {
        if (kind === 'hunk') {
            [before, after] = [-1, -1];
            return [{ kind: 'plain', text }];
        }
        const result = tokenize(text, language, kind === 'remove' ? before : after);
        if (kind !== 'add') before = result.open;
        if (kind !== 'remove') after = result.open;
        return result.tokens;
    });
}

/** Cuts the pieces at the edges of the changed spot so that both colorings work together. */
export function splitAt(tokens: Token[], [from, to]: [number, number]): (Token & { isChanged: boolean })[] {
    let at = 0;
    return tokens.flatMap(({ kind, text }) => {
        const start = at;
        at += text.length;
        const cuts = [start, ...[from, to].filter((cut) => cut > start && cut < at), at];
        return cuts.slice(1).map((end, index) => {
            const begin = cuts[index] ?? start;
            return { kind, text: text.slice(begin - start, end - start), isChanged: begin >= from && end <= to && from < to };
        });
    });
}
