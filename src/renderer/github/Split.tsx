import type { ReactNode } from 'react';

/** The list, and beside it the details if there is room. */
export function Split({ pane, children }: { pane?: ReactNode; children: ReactNode }) {
    return (
        <div className="gh-body">
            <div className="gh-list scroll">{children}</div>
            {pane && <div className="gh-side">{pane}</div>}
        </div>
    );
}

export const Inline = ({ children }: { children: ReactNode }) => <li className="gh-inline">{children}</li>;
