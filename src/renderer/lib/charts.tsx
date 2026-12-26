import type { ReactNode } from 'react';
import { tint } from '../github/parts.tsx';
import { Button } from '../ui/Button.tsx';

export interface Slice {
    key: string;
    name: string;
    amount: number;
    color: string;
    onClick?: () => void;
}

/** Shares of a whole as one bar, names and numbers below. */
export function ShareBar({ slices, label }: { slices: Slice[]; label: string }) {
    const shown = slices.filter(({ amount }) => amount > 0);
    if (shown.length === 0) return null;
    return (
        <div className="share" role="group" aria-label={label}>
            <div className="share-bar">
                {shown.map(({ key, name, amount, color }) => (
                    <i key={key} title={`${name}: ${amount}`} style={{ ...tint(color), flexGrow: amount }} />
                ))}
            </div>
            <div className="share-names">
                {shown.map(({ key, name, amount, color, onClick }) => (
                    <Button key={key} style={tint(color)} disabled={!onClick} onClick={onClick}>
                        <i />
                        {name} <b>{amount}</b>
                    </Button>
                ))}
            </div>
        </div>
    );
}

/** One column per day, a value is only in the tooltip. */
export function Columns({ values, color, children }: { values: { key: string; share: number; title: string }[]; color: string; children?: ReactNode }) {
    return (
        <figure className="day-columns" style={tint(color)}>
            <div>
                {values.map(({ key, share, title }) => (
                    <span key={key} title={title}>
                        <i style={{ height: `${Math.round(share * 100)}%` }} />
                    </span>
                ))}
            </div>
            {children && <figcaption>{children}</figcaption>}
        </figure>
    );
}
