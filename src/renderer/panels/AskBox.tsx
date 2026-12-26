import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { notice } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

export interface AskTarget {
    /** Sends at once. */
    onSend?: ((text: string) => Promise<boolean>) | undefined;
    /** Only writes into the input. */
    onInsert?: ((text: string) => Promise<boolean>) | undefined;
}

interface AskBoxProps extends AskTarget {
    /** Spot in the window below which the field appears. */
    x: number;
    y: number;
    subject: string;
    /** Turns the question into the whole text including details about the spot. */
    compose: (request: string) => Promise<string>;
    onClose: () => void;
}

const EDGE = 12;

/** The small field at a marked spot: write, Enter, and Claude knows what it is about. */
export function AskBox({ x, y, subject, compose, onSend, onInsert, onClose }: AskBoxProps) {
    const [text, setText] = useState('');
    const [isSending, setSending] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState({ left: x, top: y });
    useLayoutEffect(() => {
        const rect = box.current?.getBoundingClientRect();
        if (rect) setPlace({ left: Math.max(EDGE, Math.min(x, innerWidth - rect.width - EDGE)), top: Math.max(EDGE, Math.min(y, innerHeight - rect.height - EDGE)) });
    }, [x, y]);
    const deliver = async (way: AskTarget['onSend']) => {
        if (isSending || (!text.trim() && way === onSend)) return;
        setSending(true);
        const full = await compose(text.trim());
        if (!way) {
            await navigator.clipboard.writeText(full);
            notice(t.panels.copiedNoClaudeIsRunning);
        } else if (await way(full)) notice(way === onSend ? t.panels.sentToClaude : t.panels.nowInClaudesInput);
        else {
            setSending(false);
            return notice(t.panels.theClaudeWindow);
        }
        onClose();
    };
    return createPortal(
        <div ref={box} className="ask-box" role="dialog" aria-label={t.panels.toClaude} style={place}>
            <small>{subject}</small>
            <textarea
                autoFocus
                rows={3}
                value={text}
                aria-label={t.panels.whatShouldClaudeDoHere}
                placeholder={t.panels.whatShouldClaudeDoHere}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Escape') onClose();
                    else if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        void deliver(onSend);
                    }
                }}
            />
            <div className="chips">
                <Button icon={onSend ? 'send' : 'copy'} variant="primary" disabled={isSending || !text.trim()} onClick={() => void deliver(onSend)}>
                    {onSend ? t.panels.sendToClaude : t.panels.copy}
                </Button>
                {onInsert && (
                    <Button icon="edit" disabled={isSending} onClick={() => void deliver(onInsert)}>
                        {t.panels.onlyIntoTheInput}
                    </Button>
                )}
                <Button onClick={onClose}>
                    {t.panels.cancel}
                </Button>
            </div>
        </div>,
        document.body,
    );
}
