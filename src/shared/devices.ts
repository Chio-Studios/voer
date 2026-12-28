import type { System } from './platform.ts';
import type { ClaudeStatus, SessionState, SessionSummary, ShownPage } from './types.ts';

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
    /** It may give tasks to Claude on this computer. */
    mayWork: boolean;
    /** It may operate this computer: type into terminals, put files here and whatever comes with a window. */
    mayOperate: boolean;
    /** What it has told about itself, missing before the first connection. */
    facts?: DeviceFacts;
}

/** `open`: waits for the other device. `connecting`: on the way there. `compare`: both show the code. `waiting`: confirmed here, not yet over there. */
export type Pairing = { phase: 'open'; until: number } | { phase: 'connecting' } | { phase: 'compare' | 'waiting'; code: string };

/** `found`: was paired already and is connected again. */
export type PairingEnd = 'paired' | 'found' | 'cancelled' | 'late' | 'broken' | 'unreachable' | 'refused' | 'self';

/** How freely Claude works on a computer. `from`: where that is set, in Vör or in Claude Code itself. */
export interface ClaudeAsking {
    how: 'never' | 'rarely' | 'commands' | 'asks' | 'unknown';
    from: 'voer' | 'claude';
}

export interface DevicesState {
    isOn: boolean;
    name: string;
    /** Addresses of this computer in the local network, with port. */
    addresses: string[];
    devices: Device[];
    /** Applies to tasks from other devices exactly as to those typed here. */
    asking: ClaudeAsking;
    pairing: Pairing | null;
    /** How the last attempt ended. */
    pairingEnd: PairingEnd | null;
    /** No port could be opened, the key could not be read, or the last change is not on the disk yet. */
    problem: 'port' | 'key' | 'save' | null;
}

/** Milliseconds for both ways, and how many messages arrived without having been asked for. */
export interface DeviceTest {
    thereMs: number;
    backMs: number;
    events: number;
    expected: number;
}

/** What a device tells the others about one of its open sessions. Names and paths stay as they are written there. */
export interface SharedSession extends Pick<SessionSummary, 'id' | 'title' | 'startedAt' | 'updatedAt' | 'toolCount' | 'messageCount' | 'mix' | 'topTools' | 'lastText' | 'lastStep'> {
    state: SessionState;
    project: string;
    folder: string;
    /** `owner/name` on GitHub, otherwise empty. */
    github: string;
    /** How many workers are running in it. */
    workers: number;
    /** How full the context is in percent, missing until it is known. */
    context?: number;
    /** Its window in Vör over there. Missing if it runs in another terminal, or with an older version. */
    window?: SharedWindow;
}

export interface SharedWindow {
    /** Stays the same after `/clear`, unlike the session. */
    id: string;
    isRunning: boolean;
    /** The plain terminal inside of it. */
    isShellRunning: boolean;
}

export interface RemoteSession extends SharedSession {
    /** Unique across all devices, see `remoteKey`. */
    key: string;
    deviceId: string;
    deviceName: string;
    /** The device is not connected, this is the last known state. */
    isAway: boolean;
}

/** What is waiting for an answer or a look over there. Without a connection nobody knows whether it still is. */
export const waitingThere = (remotes: RemoteSession[]) => remotes.filter(({ state, isAway }) => !isAway && (state === 'asks' || state === 'done'));

export const remoteKey = (deviceId: string, sessionId: string) => `${deviceId}/${sessionId}`;

/** What of a window over there is shown: Claude Code or the plain terminal. */
export type WindowPart = 'claude' | 'shell';
/** Names a terminal on another device. Own ones never contain a slash. */
export const remoteTerminal = (deviceId: string, window: string, part: WindowPart) => `${deviceId}/${window}/${part}`;
export const isRemoteTerminal = (id: string) => id.includes('/');

export interface SharedRepo {
    path: string;
    name: string;
    branch: string;
    /** Files not committed, and commits not pushed. */
    changed: number;
    ahead: number;
}

export interface SharedService {
    port: number;
    title: string;
    repo: string;
    /** Answers with a web page, otherwise it is something a page may need. */
    isPage: boolean;
}

/** What belongs to a window over there, only for a device that may operate it. */
export interface WindowInfo {
    repos: SharedRepo[];
    status?: ClaudeStatus;
    /** Dev servers of this session, only these can be reached. */
    services: SharedService[];
    /** Web pages Claude is showing there, the latest first. */
    pages: Pick<ShownPage, 'url' | 'title' | 'note' | 'at'>[];
}

/** Another device has a window of this computer open and may type there. */
export interface Operator {
    terminalId: string;
    deviceId: string;
    deviceName: string;
}

export const MOST_FILE_SIZE = 50_000_000;

export interface SharedProject {
    path: string;
    name: string;
    github: string;
    branch: string;
    isUnreal: boolean;
}

export interface DeviceFacts {
    /** Installed versions of the Unreal Engine. */
    unreal: string[];
    hasSimulator: boolean;
    projects: SharedProject[];
    /** How freely Claude works over there. */
    asking: ClaudeAsking['how'];
    /** This computer may give tasks to Claude over there. */
    mayWork: boolean;
    /** This computer may operate that one. */
    mayOperate: boolean;
}

/** Why a device has not taken a task. `unsure`: the connection broke before the answer came. */
export type OrderRefusal = 'forbidden' | 'empty' | 'gone' | 'asks' | 'outside' | 'typing' | 'open' | 'project' | 'many' | 'failed' | 'unsure' | 'away';
export interface OrderAnswer {
    refusal?: OrderRefusal;
    /** The session it went to, or the one that is already open there. */
    session?: string;
    title?: string;
    /** Accepted, but it only goes in once Claude is done there and the input is empty. */
    isWaiting?: boolean;
}

/** A task that came from another device, whether it was carried out or not. */
export interface Order {
    id: string;
    at: number;
    deviceId: string;
    deviceName: string;
    kind: 'send' | 'start';
    session?: string;
    title: string;
    text: string;
    refusal?: OrderRefusal;
    /** How often in a row the same was refused. */
    count?: number;
    /** `waiting`: not yet in the input. `dropped`: never sent, because the permission, the session or the app was gone before.
     *  `left`: in the input, but not sent, because something changed right before Enter. */
    state?: 'waiting' | 'dropped' | 'left';
}
