import type { ReactNode } from 'react';
import type { PanelKind } from '../../shared/types.ts';
import { PanelButtons } from './PanelButtons.tsx';

interface PanelProps {
    title: string;
    /** Stands in the header instead of the title, for example a switch that already names it. */
    heading?: ReactNode;
    /** Short detail next to the title. */
    fact?: ReactNode;
    /** Actions on the right of the header. */
    tools?: ReactNode;
    /** Second row: what is shown, meaning switches, and what can be done with it. */
    bar?: ReactNode;
    kind?: PanelKind;
    className?: string;
    isUsed?: boolean;
    hasHeader?: boolean;
    children: ReactNode;
}

/** An island. At the top is what it is, below it what it shows; closing and detaching always at the far right. */
export function Panel({ title, heading, fact, tools, bar, kind, className = '', isUsed = false, hasHeader = true, children }: PanelProps) {
    return (
        <section className={`panel ${className}`} aria-label={title} data-used={isUsed || undefined}>
            {hasHeader && (
                <header>
                    {heading ?? <h2>{title}</h2>}
                    {fact && <em>{fact}</em>}
                    <span className="gap" />
                    {tools}
                    {kind && <PanelButtons kind={kind} />}
                </header>
            )}
            {bar && <div className="panel-bar">{bar}</div>}
            {children}
        </section>
    );
}

export function Empty({ children }: { children: ReactNode }) {
    return <div className="empty">{children}</div>;
}
