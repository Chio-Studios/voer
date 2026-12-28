import type { Requests } from '../../shared/api.ts';
import type { Devices } from './Devices.ts';
import type { Orders } from './Orders.ts';
import type { RemoteWork } from './RemoteWork.ts';
import type { RemoteTerminals } from './RemoteTerminals.ts';
import type { SharedSessions } from './SharedSessions.ts';

type DeviceRequests = 'devicesState' | 'switchDevices' | 'renameDevice' | 'openPairing' | 'pairDevice' | 'confirmPairing' | 'cancelPairing' | 'testDevice' | 'unpairDevice' | 'watchRemote' | 'allowDevice' | 'sendRemote' | 'startRemote' | 'allowOperating' | 'leaveTerminal' | 'terminalDrawn' | 'sendFile' | 'remoteInfo' | 'remoteDiff' | 'remotePatch' | 'remoteImage' | 'remoteCommits' | 'remoteStep';
type Handlers = { [K in DeviceRequests]: (...args: Parameters<Requests[K]>) => ReturnType<Requests[K]> | Promise<ReturnType<Requests[K]>> };

export const deviceHandlers = (devices: Devices, shared: SharedSessions, orders: Orders, terminals: RemoteTerminals, work: RemoteWork): Handlers => ({
    devicesState: () => devices.state(),
    switchDevices: (isOn) => devices.switch(isOn === true),
    renameDevice: (name) => devices.rename(String(name)),
    openPairing: () => devices.openPairing(),
    pairDevice: (address) => devices.pairWith(String(address)),
    confirmPairing: (code) => devices.confirmPairing(String(code)),
    cancelPairing: () => devices.cancelPairing(),
    testDevice: (id) => devices.test(String(id)),
    unpairDevice: (id) => devices.unpair(String(id)),
    watchRemote: (keys) => shared.watch(Array.isArray(keys) ? keys.map(String) : []),
    allowDevice: (id, isAllowed) => devices.allow(String(id), isAllowed === true),
    sendRemote: (key, text) => {
        const [deviceId = '', session = ''] = String(key).split('/');
        return orders.sendTo(deviceId, session, String(text));
    },
    startRemote: (deviceId, project, text) => {
        const facts = devices.facts.get(String(deviceId));
        // Whoever only operates begins with an empty window, everything else is a task.
        return !text && facts?.mayOperate && !facts.mayWork ? terminals.start(String(deviceId), String(project)) : orders.startOn(String(deviceId), String(project), String(text));
    },
    allowOperating: (id, isAllowed) => devices.allowOperating(String(id), isAllowed === true),
    leaveTerminal: (id) => terminals.leave(String(id)),
    terminalDrawn: (id, got) => terminals.drawn(String(id), Number(got)),
    remoteInfo: (window) => work.info(String(window)),
    remoteDiff: (window, repo, scope) => work.diff(String(window), String(repo), scope),
    remotePatch: (window, repo, scope, path) => work.patch(String(window), String(repo), scope, String(path)),
    remoteImage: (window, repo, scope, path, side) => work.image(String(window), String(repo), scope, String(path), side === 'before' ? 'before' : 'after'),
    remoteCommits: (window, repo, amount) => work.commits(String(window), String(repo), Number(amount)),
    remoteStep: (window, step) => work.step(String(window), String(step)),
    sendFile: (id, name, data) => terminals.sendFile(String(id), String(name), new Uint8Array(data)),
});
