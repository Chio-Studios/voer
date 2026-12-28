import { api } from './api.ts';

let isSeen = true;
const listeners = new Set<() => void>();

/** Whether anything of this window can be seen. The page itself cannot tell, its timers have to keep running for terminals and music. */
export const isInSight = () => isSeen;

export function onInSight(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** Without anyone looking, nothing has to move. */
export function watchSight(): void {
    api.on('inSight', (next) => {
        isSeen = next;
        document.documentElement.toggleAttribute('data-unseen', !next);
        for (const listener of listeners) listener();
    });
}
