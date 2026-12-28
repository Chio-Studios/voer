/** A folder of this computer that one paired device may use. */
export interface Share {
    id: string;
    /** The real path, without links. */
    folder: string;
    canRead: boolean;
    canWrite: boolean;
    /** Private folders inside that the person has ticked by hand, relative. An empty text means the folder itself. */
    includes: string[];
    /** Names or relative paths that stay here. */
    excludes: string[];
}

/** Everything one device may use. Empty after every pairing. */
export interface DeviceShares {
    folders: Share[];
    /** Conventions, CLAUDE.md, rules and skills, only to read. */
    hasRules: boolean;
    /** New files go in without asking. Never what steers Claude, and never over another file. */
    isFree: boolean;
}

/** The place of the rules, instead of the id of a folder. */
export const RULES = 'rules';

export type Withheld = 'secret' | 'private' | 'excluded' | 'large' | 'link' | 'unreadable' | 'many';
export interface WithheldFile {
    path: string;
    reason: Withheld;
}

/** What the person has to know before sharing a folder. */
export interface FolderCheck {
    folder: string;
    files: number;
    private: string[];
    withheld: WithheldFile[];
}

export interface OfferedFolder {
    id: string;
    name: string;
    canRead: boolean;
    canWrite: boolean;
}

export interface Offer {
    folders: OfferedFolder[];
    hasRules: boolean;
}

export interface SharedFile {
    /** Relative with `/`, on every system. */
    path: string;
    size: number;
    hash: string;
}

export interface SharedFileList {
    files: SharedFile[];
    withheld: WithheldFile[];
}

export type FileState = 'new' | 'same' | 'different';

/** `now` is the hash of what lies there, empty for nothing. */
export const fileState = (now: string, hash: string): FileState => (now === '' ? 'new' : now === hash ? 'same' : 'different');

/** One line of the preview before anything is transferred. */
export interface PlannedFile extends SharedFile {
    state: FileState;
    /** It tells Claude what to do, or it can be run. */
    isSteering: boolean;
}

export interface TransferPlan {
    files: PlannedFile[];
    withheld: WithheldFile[];
}

/** Either from here to the folder of a device, or from there to a folder here. */
export type TransferWish = { direction: 'out'; deviceId: string; source: string; folder: string } | { direction: 'in'; deviceId: string; folder: string; target: string };

/** Waits for the person: `in` has come and wants to a place here, `out` was requested by a session and has not gone yet. */
export interface TrayItem {
    id: string;
    at: number;
    direction: 'in' | 'out';
    deviceId: string;
    deviceName: string;
    /** The session that wanted it, empty for the person. */
    by: string;
    path: string;
    /** Where it would go: a full path here, or the name of the folder there. */
    place: string;
    size: number;
    /** Only for what goes to a place here. */
    state?: FileState;
    isSteering: boolean;
}

/** `base` is what the person has seen: the state of the file here, empty if there is none. */
export interface TrayView {
    base: string;
    /** As a Git diff, empty for anything that is not text. */
    patch: string;
    isBinary: boolean;
    /** The end is missing, there is too much of it. */
    isCut: boolean;
    /** It steers Claude or can be run and could not be shown completely, so it cannot be accepted. */
    isBlocked: boolean;
}

export type TransferOutcome = 'read' | 'searched' | 'sent' | 'waiting' | 'written' | 'accepted' | 'discarded' | 'restored';

export interface TransferEntry {
    id: string;
    at: number;
    direction: 'in' | 'out';
    deviceId: string;
    deviceName: string;
    by: string;
    outcome: TransferOutcome;
    place: string;
    files: string[];
    /** The old version is still there and can be brought back. */
    hasBackup?: boolean;
}

export interface SharesState {
    /** By device. */
    shares: Record<string, DeviceShares>;
    tray: TrayItem[];
    log: TransferEntry[];
}

export interface TransferResult {
    /** Is there now, or waits over there for the person. */
    written: number;
    waiting: number;
    failed: WithheldFile[];
}
