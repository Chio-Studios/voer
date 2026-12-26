import { createContext, useContext, useEffect, type ReactNode } from 'react';

/** Collects sections in which nothing is open. Without it empty ones are shown too. */
export const QuietParts = createContext<((title: string, isQuiet: boolean) => void) | null>(null);

interface PartProps {
    title: string;
    fact?: string;
    tools?: ReactNode;
    className?: string;
    /** Nothing is open here. */
    isQuiet?: boolean;
    children: ReactNode;
}

export function Part({ title, fact, tools, className, isQuiet = false, children }: PartProps) {
    const report = useContext(QuietParts);
    useEffect(() => {
        report?.(title, isQuiet);
        return () => report?.(title, false);
    }, [report, title, isQuiet]);
    if (report && isQuiet) return null;
    return (
        <section aria-label={title} className={className}>
            <header>
                <h3>{title}</h3>
                {fact && <span>{fact}</span>}
                {tools}
            </header>
            {children}
        </section>
    );
}
