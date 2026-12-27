import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { movedThrough, type Move } from '../shared/moves.ts';
import { systemOf } from '../shared/platform.ts';
import type { Bridge } from '../shared/api.ts';

/** The folders of projects may have moved while the app was closed, see `main/app/moves.ts`. */
const MOVED = 'moves-applied';

function moveStorage(): void {
    const rounds: Move[][] = ipcRenderer.sendSync('moves');
    const done = Number(localStorage.getItem(MOVED)) || 0;
    if (done >= rounds.length) return;
    for (const key of Object.keys(localStorage)) {
        const [before, name] = [localStorage.getItem(key) ?? '', movedThrough(key, rounds.slice(done))];
        const after = movedThrough(before, rounds.slice(done));
        if (name !== key) localStorage.removeItem(key);
        if (name !== key || after !== before) localStorage.setItem(name, after);
    }
    localStorage.setItem(MOVED, String(rounds.length));
}

moveStorage();

const bridge: Bridge = {
    system: systemOf(process.platform),
    build: process.platform === 'win32' ? Number(process.getSystemVersion().split('.')[2]) || 0 : 0,
    request: (name, ...args) => ipcRenderer.invoke(name, ...args),
    on: (name, listener) => {
        const forward = (_event: unknown, payload: Parameters<typeof listener>[0]) => listener(payload);
        ipcRenderer.on(name, forward);
        return () => ipcRenderer.off(name, forward);
    },
    write: (id, data) => ipcRenderer.send('write', id, data),
    resize: (id, cols, rows) => ipcRenderer.send('resize', id, cols, rows),
    pathOf: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('workspace', bridge);
