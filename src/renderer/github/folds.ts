import { useState } from 'react';

const KEY = 'github-folds';

function load(): Record<string, boolean> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return typeof saved === 'object' && saved !== null ? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean')) : {};
    } catch {
        return {};
    }
}

/** What the person has opened or closed themselves. Everything else decides on its own. */
export function useFolds() {
    const [folds, setFolds] = useState(load);
    const fold = (key: string, isOpen: boolean) => {
        const next = { ...folds, [key]: isOpen };
        localStorage.setItem(KEY, JSON.stringify(next));
        setFolds(next);
    };
    return [folds, fold] as const;
}
