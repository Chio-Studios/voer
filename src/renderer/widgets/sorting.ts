import { useState } from 'react';
import type { DayProject, PromptTemplate } from '../../shared/types.ts';
import { byAlphabet } from '../../shared/words.ts';

export const byName = <T,>(nameOf: (entry: T) => string) => (a: T, b: T) => byAlphabet(nameOf(a), nameOf(b));

/** Remembered sort order of a list. The first entry applies as long as nothing was chosen. */
export function useSort<T extends string>(list: string, options: [T, string][]): [T, (sort: T) => void] {
    const key = `sort-${list}`;
    const [sort, setSort] = useState<T>(() => {
        const saved = localStorage.getItem(key);
        return (options.find(([value]) => value === saved) ?? options[0])?.[0] as T;
    });
    const choose = (next: T) => {
        localStorage.setItem(key, next);
        setSort(next);
    };
    return [sort, choose];
}

export type DaySort = 'commits' | 'sessions' | 'name';

export function sortDays(days: DayProject[], sort: DaySort): DayProject[] {
    const names = byName((day: DayProject) => day.name);
    return days.toSorted((a, b) => (sort === 'name' ? 0 : b[sort].length - a[sort].length) || names(a, b));
}

export interface Prompt {
    key: string;
    title: string;
    note: string;
    text: string;
    template?: PromptTemplate;
}

/** By name the person's own templates come before the skills, otherwise only what was used last counts. */
export function sortPrompts(own: Prompt[], skills: Prompt[], sort: 'name' | 'used', used: Record<string, number>): Prompt[] {
    const names = byName((entry: Prompt) => entry.title);
    const named = [...own.toSorted(names), ...skills.toSorted(names)];
    return sort === 'used' ? named.sort((a, b) => (used[b.key] ?? 0) - (used[a.key] ?? 0)) : named;
}
