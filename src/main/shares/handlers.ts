import type { Requests } from '../../shared/api.ts';
import type { RemoteFiles } from './RemoteFiles.ts';
import type { ShareDesk } from './ShareDesk.ts';
import type { ShareStore } from './ShareStore.ts';

export interface ShareParts {
    store: ShareStore;
    desk: ShareDesk;
    remote: RemoteFiles;
    onChange: () => void;
}

type ShareRequests = 'sharesState' | 'checkShare' | 'saveShare' | 'removeShare' | 'setShares' | 'sharesOn' | 'planTransfer' | 'transferFiles' | 'trayView' | 'acceptFile' | 'discardFile' | 'restoreFile';
type Handlers = { [K in ShareRequests]: (...args: Parameters<Requests[K]>) => ReturnType<Requests[K]> | Promise<ReturnType<Requests[K]>> };

const words = (value: unknown) => (Array.isArray(value) ? value.map(String).map((entry) => entry.trim()) : []);

export const shareHandlers = ({ store, desk, remote, onChange }: ShareParts): Handlers => ({
    sharesState: () => desk.state(),
    checkShare: (folder) => desk.check(String(folder)),
    saveShare: (deviceId, share) => {
        store.put(String(deviceId), { ...(share.id ? { id: String(share.id) } : {}), folder: String(share.folder), canRead: share.canRead === true, canWrite: share.canWrite === true, includes: words(share.includes), excludes: words(share.excludes).filter(Boolean) });
        onChange();
    },
    removeShare: (deviceId, id) => {
        store.remove(String(deviceId), String(id));
        onChange();
    },
    setShares: (deviceId, part) => {
        store.set(String(deviceId), { ...(typeof part.hasRules === 'boolean' ? { hasRules: part.hasRules } : {}), ...(typeof part.isFree === 'boolean' ? { isFree: part.isFree } : {}) });
        onChange();
    },
    sharesOn: (deviceId) => remote.offer(String(deviceId)),
    planTransfer: (wish) => desk.plan(wish),
    transferFiles: (wish, paths) => desk.transfer(wish, words(paths)),
    trayView: (id) => desk.view(String(id)),
    acceptFile: (id, base) => desk.accept(String(id), String(base)),
    discardFile: (id) => desk.discard(String(id)),
    restoreFile: (id) => desk.restore(String(id)),
});
