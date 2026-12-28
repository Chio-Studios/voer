import type { Block } from '../../shared/widgets.ts';
import { Markdown } from '../lib/markdown.tsx';
import { openUrl } from '../lib/tasks.ts';

export type TextBlockData = Extract<Block, { type: 'text' }>;

/** A text in a custom widget, and in its preview. */
export const TextBlock = ({ block }: { block: TextBlockData }) => (block.isMarkdown ? <Markdown source={block.label} onLink={openUrl} isOwnText /> : <p>{block.label}</p>);
