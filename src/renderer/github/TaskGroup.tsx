import { useState, type ReactNode } from 'react';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { shownOf } from './groups.ts';
import { tint } from './parts.tsx';
import { t } from '../../texts/index.ts';

interface TaskGroupProps<Entry> {
    name: string;
    hint?: string;
    color: string;
    amount: string | number;
    entries: Entry[];
    isOpen: boolean;
    isLive?: boolean;
    /** While searching everything stays open and complete. */
    isSearching: boolean;
    onFold: (isOpen: boolean) => void;
    children: (entry: Entry) => ReactNode;
}

/** A project or a column of a roadmap, to open and close. */
export function TaskGroup<Entry>({ name, hint, color, amount, entries, isOpen, isLive = false, isSearching, onFold, children }: TaskGroupProps<Entry>) {
    const [isAll, setAll] = useState(false);
    const shown = shownOf(entries, isAll || isSearching);
    return (
        <section className="gh-group" aria-label={name} style={tint(color)}>
            <h3>
                <Button className="gh-group-head" aria-expanded={isOpen} aria-disabled={isSearching || undefined} title={hint} onClick={() => !isSearching && onFold(!isOpen)}>
                    <Icon name="forward" />
                    <i />
                    {name}
                    <small>{amount}</small>
                    {isLive && <span className="gh-live">{t.project.sessionOpen}</span>}
                </Button>
            </h3>
            {isOpen && (
                <ul>
                    {shown.map(children)}
                    {shown.length < entries.length && (
                        <li>
                            <Button variant="link" className="gh-more" onClick={() => setAll(true)}>
                                {t.project.moreToShow(entries.length - shown.length)}
                            </Button>
                        </li>
                    )}
                </ul>
            )}
        </section>
    );
}
