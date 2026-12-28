import { useRef } from 'react';
import { MOST_TEXT } from '../../shared/widgets.ts';
import { hasMainKey, keys } from '../lib/keys.ts';
import { Button } from '../ui/Button.tsx';
import { formatText, type TextFormat } from './text-format.ts';
import { TextBlock, type TextBlockData } from './TextBlock.tsx';
import { t } from '../../texts/index.ts';

const formats = (): [TextFormat, string][] => [
    ['big', t.widgets.textBig],
    ['middle', t.widgets.textMiddle],
    ['small', t.widgets.textSmall],
    ['bold', t.widgets.textBold],
    ['list', t.widgets.textList],
];

/** Text over several lines, with buttons for those who don't know Markdown and a preview as in the widget. */
export function TextEditor({ block, onChange }: { block: TextBlockData; onChange: (text: string) => void }) {
    const field = useRef<HTMLTextAreaElement>(null);
    const apply = (format: TextFormat) => {
        const area = field.current;
        if (!area) return;
        const { from, to, insert, selection } = formatText(area.value, area.selectionStart, area.selectionEnd, format);
        if (area.value.length - (to - from) + insert.length > MOST_TEXT) return;
        area.focus();
        area.setSelectionRange(from, to);
        // Typed like by hand, only then ⌘Z takes it back.
        if (from !== to || insert) document.execCommand(insert ? 'insertText' : 'delete', false, insert);
        area.setSelectionRange(...selection);
    };
    return (
        <div className="text-editor">
            <div className="chips" role="group" aria-label={t.widgets.textFormat}>
                {formats().map(([format, name]) => (
                    <Button key={format} title={t.widgets.textAgain} onMouseDown={(event) => event.preventDefault()} onClick={() => apply(format)}>
                        {name}
                    </Button>
                ))}
            </div>
            <textarea
                ref={field}
                className="scroll"
                aria-label={t.widgets.text}
                placeholder={t.widgets.textPlaceholder}
                maxLength={MOST_TEXT}
                value={block.label}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key !== 'Enter' || !hasMainKey(event)) return;
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                }}
            />
            <small>{keys(t.widgets.textKeys)}</small>
            {block.label.trim() && (
                <>
                    <small>{t.widgets.textPreview}</small>
                    <div className="text-preview scroll">
                        <TextBlock block={block} />
                    </div>
                </>
            )}
        </div>
    );
}
