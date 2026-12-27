import type { System } from './platform.ts';

/** Where a device listens unless something else is already there. */
export const DEVICE_PORT = 47_610;
export const MAX_DEVICE_NAME = 40;

/** `ended`: unpaired over there. `differs`: the other version of the app speaks another protocol. */
export type DeviceLinkState = 'connected' | 'away' | 'ended' | 'differs';

export interface Device {
    id: string;
    name: string;
    system: System;
    state: DeviceLinkState;
    lastSeenAt: number;
    /** Where it was reached last. */
    address: string;
}

/** `open`: waits for the other device. `connecting`: on the way there. `compare`: both show the code. `waiting`: confirmed here, not yet over there. */
export type Pairing = { phase: 'open'; until: number } | { phase: 'connecting' } | { phase: 'compare' | 'waiting'; code: string };

export type PairingEnd = 'paired' | 'cancelled' | 'late' | 'broken' | 'unreachable' | 'refused' | 'self';

export interface DevicesState {
    isOn: boolean;
    name: string;
    /** Addresses of this computer in the local network, with port. */
    addresses: string[];
    devices: Device[];
    pairing: Pairing | null;
    /** How the last attempt ended. */
    pairingEnd: PairingEnd | null;
    /** No port could be opened or the key could not be read. */
    problem: 'port' | 'key' | null;
}

/** Milliseconds for both ways, and how many messages arrived without having been asked for. */
export interface DeviceTest {
    thereMs: number;
    backMs: number;
    events: number;
    expected: number;
}
