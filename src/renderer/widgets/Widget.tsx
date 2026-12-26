import type { ReactNode } from 'react';
import { setState } from '../lib/store.ts';
import { useEntry } from './entry.ts';
import { KINDS } from './kinds.ts';
import { Button } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { t } from '../../texts/index.ts';

/** `fact` is the most important thing in one word. It stands alone as long as the card is too small for the content. */
export function Widget({ title, fact, isAlert, isLoading, tools, children }: { title: string; fact?: string; isAlert?: boolean; isLoading?: boolean; tools?: ReactNode; children: ReactNode }) {
    const entry = useEntry();
    const hasForm = entry.kind === 'custom' || KINDS[entry.kind].fields !== undefined;
    return (
        <section className="widget" data-kind={entry.kind} data-alert={isAlert || undefined} data-loading={isLoading || undefined} aria-busy={isLoading || undefined} aria-label={title}>
            <header>
                <h2>{title}</h2>
                {fact && <strong className="fact">{fact}</strong>}
                {tools}
                {hasForm && (
                    <Button icon="edit" className="widget-edit" onClick={() => setState({ overlay: 'widgets', widgetDraft: entry })}>
                        {t.widgets.edit}
                    </Button>
                )}
            </header>
            <div className="widget-body scroll">{children}</div>
        </section>
    );
}

export function SortBar<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (value: T) => void }) {
    return (
        <div className="widget-bar" aria-label={t.widgets.sort} role="group">
            <Choice value={value} options={options} onChange={onChange} />
        </div>
    );
}

/** A row with text and a small detail on the right. */
export function Row({ mark, title, note, hint, onClick, children }: { mark?: ReactNode; title: string; note?: ReactNode; hint?: string; onClick?: () => void; children?: ReactNode }) {
    return (
        <li className="widget-row">
            <Button title={hint ?? title} onClick={onClick} disabled={!onClick}>
                {mark}
                <span>{title}</span>
                {note && <small>{note}</small>}
            </Button>
            {children}
        </li>
    );
}

export const Quiet = ({ children }: { children: ReactNode }) => <p className="quiet">{children}</p>;
