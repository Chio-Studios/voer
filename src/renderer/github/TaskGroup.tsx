import { useState, type MouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { setState } from '../lib/store.ts';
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
    /** The entry whose details are open. It is never folded away, otherwise Esc would close something invisible. */
    isSelected: (entry: Entry) => boolean;
    /** While searching everything stays open and complete. */
    isSearching: boolean;
    onFold: (isOpen: boolean) => void;
    children: (entry: Entry) => ReactNode;
}

/** A project or a column of a roadmap, to open and close. */
export function TaskGroup<Entry>({ name, hint, color, amount, entries, isOpen: isUnfolded, isLive = false, isSelected, isSearching, onFold, children }: TaskGroupProps<Entry>) {
    const [isAll, setAll] = useState(false);
    const selected = entries.findIndex(isSelected);
    const isOpen = isUnfolded || selected >= 0;
    const few = shownOf(entries, isAll || isSearching);
    const shown = selected < few.length ? few : entries;
    const fold = () => {
        if (isSearching) return;
        if (isOpen && selected >= 0) setState({ gitHubTask: '' });
        onFold(!isOpen);
    };
    // The button disappears, the keyboard goes on with the first row it brought.
    const showAll = (event: MouseEvent<HTMLElement>) => {
        const list = event.currentTarget.closest('ul');
        flushSync(() => setAll(true));
        list?.querySelectorAll<HTMLElement>('[data-row]')[shown.length]?.focus();
    };
    return (
        <section className="gh-group" aria-label={name} style={tint(color)}>
            <h3>
                <Button className="gh-group-head" aria-expanded={isOpen} aria-disabled={isSearching || undefined} title={hint} onClick={fold}>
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
                            <Button variant="link" className="gh-more" onClick={showAll}>
                                {t.project.moreToShow(entries.length - shown.length)}
                            </Button>
                        </li>
                    )}
                </ul>
            )}
        </section>
    );
}
