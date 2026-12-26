import type { ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import { parseBlocks, type Block } from './markdown-blocks.ts';
import { t } from '../../texts/index.ts';

const INLINE = /`([^`]+)`|\*\*([^*]+)\*\*|\[\[([^\]|]+)[^\]]*\]\]|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)<>]+)/g;

function Inline({ text, onLink }: { text: string; onLink: (target: string) => void }) {
    const parts: ReactNode[] = [];
    let end = 0;
    for (const match of text.matchAll(INLINE)) {
        const [whole, code, bold, wiki, label, target, url] = match;
        parts.push(text.slice(end, match.index));
        end = match.index + whole.length;
        const link = wiki ?? target ?? url;
        if (code !== undefined) parts.push(<code key={match.index}>{code}</code>);
        else if (bold !== undefined) parts.push(<b key={match.index}>{bold}</b>);
        else if (link !== undefined)
            parts.push(
                <Button variant="link" key={match.index} onClick={() => onLink(link)}>
                    {label ?? link}
                </Button>,
            );
    }
    parts.push(text.slice(end));
    return parts;
}

function MarkdownBlock({ block, onLink, onCode }: { block: Block; onLink: (target: string) => void; onCode?: ((text: string) => void) | undefined }) {
    switch (block.kind) {
        case 'heading':
            return (
                <h3 data-level={block.level}>
                    <Inline text={block.text} onLink={onLink} />
                </h3>
            );
        case 'code':
            if (!onCode) return <pre>{block.text}</pre>;
            return (
                <div className="code-block">
                    <pre>{block.text}</pre>
                    <Button icon="send" onClick={() => onCode(block.text)}>
                        {t.lib.giveToASession}
                    </Button>
                </div>
            );
        case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
                <List start={block.ordered ? block.start : undefined}>
                    {block.items.map((item, index) => (
                        <li key={index}>
                            <Inline text={item.text} onLink={onLink} />
                            {item.children.length > 0 && (
                                <ul>
                                    {item.children.map((child, place) => (
                                        <li key={place}>
                                            <Inline text={child} onLink={onLink} />
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </li>
                    ))}
                </List>
            );
        }
        case 'table':
            return (
                <table>
                    <tbody>
                        {block.rows.map((row, index) => (
                            <tr key={index}>
                                {row.map((cell, column) => (
                                    <td key={column}>
                                        <Inline text={cell} onLink={onLink} />
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            );
        default:
            return (
                <p className={block.kind}>
                    <Inline text={block.text} onLink={onLink} />
                </p>
            );
    }
}

export function Markdown({ source, onLink, onCode }: { source: string; onLink: (target: string) => void; onCode?: ((text: string) => void) | undefined }) {
    return (
        <div className="markdown">
            {parseBlocks(source).map((block, index) => (
                <MarkdownBlock key={index} block={block} onLink={onLink} onCode={onCode} />
            ))}
        </div>
    );
}
