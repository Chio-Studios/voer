import type { ReactNode } from 'react';

/** A small island inside a view: heading, short detail, at most one action. */
export function Island({ title, fact, tools, children }: { title: string; fact?: ReactNode; tools?: ReactNode; children: ReactNode }) {
    return (
        <section className="island" aria-label={title}>
            <header>
                <h2>{title}</h2>
                {fact && <span>{fact}</span>}
                <span className="gap" />
                {tools}
            </header>
            {children}
        </section>
    );
}
