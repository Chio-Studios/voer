import { createContext, useContext, useEffect, useState } from 'react';
import type { WidgetEntry } from '../../shared/widgets.ts';
import { errorText } from '../lib/api.ts';

const Entry = createContext<WidgetEntry>({ id: '', kind: 'custom', title: '', config: {} });
export const EntryProvider = Entry.Provider;
/** The widget a component is currently in, with its details. */
export const useEntry = () => useContext(Entry);

export const textOf = (config: WidgetEntry['config'], key: string) => (typeof config[key] === 'string' ? config[key] : '');
export const numberOf = (config: WidgetEntry['config'], key: string, fallback: number) => (Number(config[key]) > 0 ? Number(config[key]) : fallback);
export const isSet = (config: WidgetEntry['config'], key: string) => config[key] === true;

/** Gets something at once and then again and again. After an error the last state stays, the reason stands beside it. */
export function useRefresh<T>(load: () => Promise<T>, every: number, key: string): { data: T | undefined; error: string; isLoading: boolean; reload: () => void } {
    const [data, setData] = useState<T>();
    const [error, setError] = useState('');
    const [round, setRound] = useState(0);
    const [isLoading, setLoading] = useState(true);
    useEffect(() => {
        let isCurrent = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        setLoading(true);
        const next = async () => {
            try {
                const found = await load();
                if (!isCurrent) return;
                setData(found);
                setError('');
            } catch (reason) {
                if (isCurrent) setError(errorText(reason));
            }
            if (!isCurrent) return;
            // Only the first load and one's own click show the loader, otherwise it flickers every round.
            setLoading(false);
            timer = setTimeout(next, every);
        };
        void next();
        return () => {
            isCurrent = false;
            clearTimeout(timer);
        };
        // `load` is new with every render, what matters is in `key`.
    }, [key, every, round]);
    return { data, error, isLoading, reload: () => setRound((current) => current + 1) };
}
