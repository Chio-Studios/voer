import { readBlocks, type Block, type BlockType } from '../../shared/widgets.ts';
import { BLOCKS, newBlock } from './kinds.ts';
import { TextEditor } from './TextEditor.tsx';
import { ProjectSelect } from './ProjectSelect.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const TYPES = Object.keys(BLOCKS) as BlockType[];

function Text({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void }) {
    return (
        <label>
            {label}
            <input value={value} placeholder={placeholder} spellCheck={false} onChange={(event) => onChange(event.target.value)} />
        </label>
    );
}

/** Puts together a custom widget from blocks. Keys are separate, they go to the main process encrypted. */
export function BlockEditor({ value, secrets, onChange, onSecret }: { value: unknown; secrets: Record<string, string>; onChange: (blocks: Block[]) => void; onSecret: (blockId: string, secret: string) => void }) {
    const blocks = readBlocks(value);
    const patch = (id: string, change: Partial<Record<string, string | number | boolean>>) => onChange(blocks.map((block) => (block.id === id ? ({ ...block, ...change } as Block) : block)));
    const move = (index: number, by: number) => {
        const next = [...blocks];
        const [moved] = next.splice(index, 1);
        if (moved) next.splice(index + by, 0, moved);
        onChange(next);
    };
    return (
        <div className="block-editor">
            {blocks.map((block, index) => (
                <fieldset key={block.id}>
                    <legend>{BLOCKS[block.type].name}</legend>
                    {block.type === 'text' ? <TextEditor block={block} onChange={(label) => patch(block.id, { label, isMarkdown: true })} /> : <Text label={t.widgets.name} value={block.label} onChange={(label) => patch(block.id, { label })} />}
                    {'url' in block && <Text label={t.widgets.address} value={block.url} placeholder={t.widgets.apiExample} onChange={(url) => patch(block.id, { url })} />}
                    {'path' in block && <Text label={t.widgets.placeInTheAnswer} value={block.path} placeholder={t.widgets.pathExample} onChange={(path) => patch(block.id, { path })} />}
                    {block.type === 'value' && <Text label={t.widgets.unit} value={block.unit} placeholder="€" onChange={(unit) => patch(block.id, { unit })} />}
                    {block.type === 'bar' && <Text label={t.widgets.maximum} value={String(block.most)} onChange={(most) => patch(block.id, { most: Number(most) || 0 })} />}
                    {block.type === 'list' && <Text label={t.widgets.fieldPerEntry} value={block.field} placeholder="name" onChange={(field) => patch(block.id, { field })} />}
                    {'path' in block && (
                        <label>
                            {t.widgets.keyOnlyIfNeeded}
                            <input type="password" autoComplete="off" value={secrets[block.id] ?? ''} placeholder={t.widgets.leaveEmptyToKeep} onChange={(event) => onSecret(block.id, event.target.value)} />
                        </label>
                    )}
                    {block.type === 'command' && (
                        <>
                            <Text label={t.widgets.command} value={block.command} placeholder="pnpm gates" onChange={(command) => patch(block.id, { command })} />
                            <label>
                                {t.widgets.folder}
                                <ProjectSelect label={t.widgets.project} value={block.project} empty={t.widgets.ownHomeFolder} onChange={(project) => patch(block.id, { project })} />
                            </label>
                        </>
                    )}
                    <div className="chips">
                        <Button icon="up" disabled={index === 0} onClick={() => move(index, -1)}>
                            {t.widgets.moveUp}
                        </Button>
                        <Button icon="down" disabled={index === blocks.length - 1} onClick={() => move(index, 1)}>
                            {t.widgets.moveDown}
                        </Button>
                        <Button icon="trash" onClick={() => onChange(blocks.filter(({ id }) => id !== block.id))}>
                            {t.widgets.remove}
                        </Button>
                    </div>
                </fieldset>
            ))}
            <div className="chips">
                {TYPES.map((type) => (
                    <Button icon="plus" key={type} title={BLOCKS[type].note} onClick={() => onChange([...blocks, newBlock(type)])}>
                        {BLOCKS[type].name}
                    </Button>
                ))}
            </div>
        </div>
    );
}
