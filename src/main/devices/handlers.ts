import type { Requests } from '../../shared/api.ts';
import type { Devices } from './Devices.ts';
import type { SharedSessions } from './SharedSessions.ts';

type DeviceRequests = 'devicesState' | 'switchDevices' | 'renameDevice' | 'openPairing' | 'pairDevice' | 'confirmPairing' | 'cancelPairing' | 'testDevice' | 'unpairDevice' | 'watchRemote';
type Handlers = { [K in DeviceRequests]: (...args: Parameters<Requests[K]>) => ReturnType<Requests[K]> | Promise<ReturnType<Requests[K]>> };

export const deviceHandlers = (devices: Devices, shared: SharedSessions): Handlers => ({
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
});
