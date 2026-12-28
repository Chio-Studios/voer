import type { ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';

const INLINE = /`([^`]+)`|\*\*\*([^*]+)\*\*\*|\*\*((?:[^*]|\*(?!\*))+)\*\*|(?<![\p{L}\p{N}*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_])_([^_\s](?:[^_]*[^_\s])?)_(?![\p{L}\p{N}_])|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)<>]+)/giu;

/** Words of a text written in the app. Everything that is not a link to the web stays what was typed. */
export function OwnInline({ text, onLink }: { text: string; onLink: (target: string) => void }) {
    const parts: ReactNode[] = [];
    let end = 0;
    for (const match of text.matchAll(INLINE)) {
        const [whole, code, both, bold, star, line, label, target, url] = match;
        const key = match.index;
        parts.push(text.slice(end, key));
        end = key + whole.length;
        const inner = (words: string) => <OwnInline text={words} onLink={onLink} />;
        const link = target ?? url;
        const italic = star ?? line;
        if (code !== undefined) parts.push(<code key={key}>{code}</code>);
        else if (both !== undefined) parts.push(<b key={key}><em>{inner(both)}</em></b>);
        else if (bold !== undefined) parts.push(<b key={key}>{inner(bold)}</b>);
        else if (italic !== undefined) parts.push(<em key={key}>{inner(italic)}</em>);
        else if (link !== undefined)
            parts.push(
                <Button variant="link" key={key} title={link} onClick={() => onLink(link)}>
                    {label ?? link}
                </Button>,
            );
    }
    parts.push(text.slice(end));
    return parts;
}
