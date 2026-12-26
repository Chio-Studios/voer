import { useState, type ReactNode } from 'react';
import { selectedCodeText } from '../lib/marking.ts';
import { AskBox, type AskTarget } from './AskBox.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

interface Selected {
    x: number;
    y: number;
    path: string;
    lines: [number, number];
    code: string;
}

function readSelection(): Selected | undefined {
    const selection = getSelection();
    const code = selection?.toString() ?? '';
    if (!selection || !code.trim()) return undefined;
    const range = selection.getRangeAt(0);
    const lineOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.line');
    const [first, last] = [lineOf(range.startContainer), lineOf(range.endContainer)];
    const path = first?.closest<HTMLElement>('[data-path]')?.dataset.path;
    if (!first || !path) return undefined;
    // If the selection reaches into the next file, only the first one counts.
    const isSame = last?.closest<HTMLElement>('[data-path]')?.dataset.path === path;
    const from = Number(first.dataset.line);
    const rects = range.getClientRects();
    const end = rects[rects.length - 1] ?? range.getBoundingClientRect();
    return { x: end.right, y: end.bottom + 6, path, lines: [from, isSame && last ? Math.max(from, Number(last.dataset.line)) : from], code };
}

/** Selected code gets a “To Claude” button, which becomes an input. */
export function CodeSelection({ repo, onSend, onInsert, children }: AskTarget & { repo: string; children: ReactNode }) {
    const [selected, setSelected] = useState<Selected>();
    const [isAsking, setAsking] = useState(false);
    const close = () => {
        setSelected(undefined);
        setAsking(false);
    };
    const subject = selected ? `${selected.path}:${selected.lines[0]}${selected.lines[1] > selected.lines[0] ? `-${selected.lines[1]}` : ''}` : '';
    return (
        <div className="code-selection" onPointerDown={close} onPointerUp={() => requestAnimationFrame(() => setSelected(readSelection()))}>
            {children}
            {selected && !isAsking && (
                <Button icon="send" className="ask-button primary" style={{ left: Math.min(selected.x, innerWidth - 130), top: Math.min(selected.y, innerHeight - 40) }} onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()} onMouseDown={(event) => event.preventDefault()} onClick={() => setAsking(true)}>
                    {t.panels.toClaude}
                </Button>
            )}
            {selected && isAsking && (
                <span onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()}>
                    <AskBox x={selected.x} y={selected.y} subject={subject} compose={async (request) => selectedCodeText(request, repo, selected.path, selected.lines, selected.code)} onSend={onSend} onInsert={onInsert} onClose={close} />
                </span>
            )}
        </div>
    );
}
