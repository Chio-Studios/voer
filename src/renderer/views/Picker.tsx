import { hasMainKey } from '../lib/keys.ts';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { setState } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

export interface PickerItem {
    key: string;
    group: string;
    title: string;
    note: ReactNode;
    search: string;
    icon?: ReactNode;
    /** `isBeside`: chosen with ⌘, it should stand beside. */
    choose: (isBeside: boolean) => void;
}

const MAX_PER_GROUP = 40;

/** Search field with a list of hits, fully usable by keyboard. */
export function Picker({ label, placeholder, items, footer, onQuery }: { label: string; placeholder: string; items: PickerItem[]; footer?: ReactNode; onQuery?: (query: string) => void }) {
    const [query, setQuery] = useState('');
    const [index, setIndex] = useState(0);
    const list = useRef<HTMLUListElement>(null);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const inTitle = (item: PickerItem) => words.every((word) => item.title.toLowerCase().includes(word));
    const hits = items.filter((item) => words.every((word) => item.search.toLowerCase().includes(word)));
    const groups = [...Map.groupBy(hits, (item) => item.group)].map(([group, entries]) => [group, [...entries.filter(inTitle), ...entries.filter((item) => !inTitle(item))].slice(0, MAX_PER_GROUP)] as const);
    const flat = groups.flatMap(([, entries]) => entries);
    const close = () => setState({ overlay: null });
    useEffect(() => {
        list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
    }, [index]);

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') close();
        else if (event.key === 'Enter') flat[index]?.choose(hasMainKey(event));
        else if (event.key === 'ArrowDown') setIndex(Math.min(flat.length - 1, index + 1));
        else if (event.key === 'ArrowUp') setIndex(Math.max(0, index - 1));
        else return;
        event.preventDefault();
        event.stopPropagation();
    };

    return (
        <div className="veil" role="dialog" aria-label={label} onPointerDown={(event) => event.target === event.currentTarget && close()} onKeyDown={onKeyDown}>
            <div className="picker">
                <input
                    autoFocus
                    aria-label={label}
                    placeholder={placeholder}
                    value={query}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        setIndex(0);
                        onQuery?.(event.target.value);
                    }}
                />
                <ul ref={list} role="listbox" className="scroll">
                    {flat.length === 0 && <li className="group-title">{t.panels.nothingFound}</li>}
                    {groups.map(([group, entries]) => (
                        <li key={group}>
                            <div className="group-title">{group}</div>
                            {entries.map((item) => (
                                <Button role="option" key={item.key} tabIndex={-1} aria-selected={flat[index] === item} onClick={(event) => item.choose(hasMainKey(event))}>
                                    {item.icon}
                                    <span>{item.title}</span>
                                    <small>{item.note}</small>
                                </Button>
                            ))}
                        </li>
                    ))}
                </ul>
                {footer}
            </div>
        </div>
    );
}
