/** What it takes from Electron. As an interface, so that it can be tried without. */
interface Quitting {
    on(event: 'will-quit', listener: (event: { preventDefault: () => void }) => void): unknown;
    quit(): void;
}

/**
 * Lets the app clean up before it ends: the first quit is held, the second one after the work goes through.
 * The second one has to come in a later turn. Until all listeners of `will-quit` have returned, Electron still counts the first one
 * as running and ignores another, also from a promise that is settled right away. Then the app would never end.
 */
export function finishBeforeQuit(app: Quitting, work: () => Promise<void>, later: (act: () => void) => void = setImmediate): void {
    let state: 'open' | 'working' | 'done' = 'open';
    app.on('will-quit', (event) => {
        if (state === 'done') return;
        event.preventDefault();
        if (state === 'working') return;
        state = 'working';
        const end = () => {
            state = 'done';
            app.quit();
        };
        void work().catch(() => undefined).then(() => later(end));
    });
}
