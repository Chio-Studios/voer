/** How often it looks whether something can go in. */
const EVERY = 500;
/** Claude Code needs a moment until pasted text is in the input. */
const PASTE_TAKES = 250;
/** `shell`: nothing to do, only something in the background is still running. */
const RESTING = ['idle', 'shell'];

/** `sent`: Enter was pressed or was not wanted. `dropped`: it never went in. `left`: it is in the input, and nobody pressed Enter. */
export type Outcome = 'sent' | 'dropped' | 'left';

interface OutboxAccess {
    /** Read from Claude Code at this very moment, not from the last round. Empty if it is not running or has not reported. */
    statusNow: (terminalId: string) => string;
    /** The transcript shows a question nobody has answered. */
    hasQuestion: (terminalId: string) => boolean;
    hasInput: (terminalId: string) => boolean;
    exists: (terminalId: string) => boolean;
    mayWork: (deviceId: string) => boolean;
    paste: (terminalId: string, text: string) => void;
    enter: (terminalId: string) => void;
    /** When someone last typed there. */
    touchedAt: (terminalId: string) => number;
    onDone: (orderId: string, outcome: Outcome) => void;
}

export interface Parcel {
    orderId: string;
    deviceId: string;
    terminalId: string;
    text: string;
    isSent: boolean;
}

/**
 * Brings text from other devices into the input of Claude Code. An Enter at the wrong moment would answer a question
 * of Claude, and text behind something half typed would no longer be a plain message. So it only acts while Claude
 * demonstrably rests, the input is empty and the permission still holds, and looks again right before Enter.
 */
export class Outbox {
    private parcels: Parcel[] = [];
    private timer: ReturnType<typeof setTimeout> | undefined;
    private isBusy = false;
    /** In the input, but not sent yet. */
    private pasted: Parcel | undefined;
    private readonly access: OutboxAccess;
    private readonly every: number;

    constructor(access: OutboxAccess, every = EVERY) {
        this.access = access;
        this.every = every;
    }

    /** `true` if it could go in right away. */
    add(parcel: Parcel): boolean {
        const isFree = this.canGo(parcel) && !this.parcels.some(({ terminalId }) => terminalId === parcel.terminalId);
        this.parcels.push(parcel);
        this.plan(0);
        return isFree;
    }

    waiting(deviceId: string): number {
        return this.parcels.filter((parcel) => parcel.deviceId === deviceId).length;
    }

    /** The permission is gone, so nothing of this device may still go in. */
    drop(deviceId: string): void {
        const gone = this.parcels.filter((parcel) => parcel.deviceId === deviceId);
        this.parcels = this.parcels.filter((parcel) => parcel.deviceId !== deviceId);
        for (const parcel of gone) this.access.onDone(parcel.orderId, parcel === this.pasted ? 'left' : 'dropped');
    }

    private rests({ terminalId }: Parcel): boolean {
        return RESTING.includes(this.access.statusNow(terminalId)) && !this.access.hasQuestion(terminalId);
    }

    private canGo(parcel: Parcel): boolean {
        return this.access.mayWork(parcel.deviceId) && !this.access.hasInput(parcel.terminalId) && this.rests(parcel);
    }

    private plan(wait = this.every): void {
        if (this.timer || this.parcels.length === 0) return;
        this.timer = setTimeout(() => {
            this.timer = undefined;
            void this.look().finally(() => this.plan());
        }, wait);
        this.timer.unref();
    }

    private async look(): Promise<void> {
        if (this.isBusy) return;
        this.isBusy = true;
        try {
            const tried = new Set<string>();
            for (const parcel of [...this.parcels]) {
                if (!this.parcels.includes(parcel)) continue;
                if (!this.access.exists(parcel.terminalId) || !this.access.mayWork(parcel.deviceId)) this.finish(parcel, 'dropped');
                // In their order, one at a time per session.
                else if (!tried.has(parcel.terminalId)) {
                    tried.add(parcel.terminalId);
                    if (this.canGo(parcel)) await this.bring(parcel);
                }
            }
        } finally {
            this.isBusy = false;
        }
    }

    private async bring(parcel: Parcel): Promise<void> {
        const { terminalId, deviceId, text, isSent } = parcel;
        this.access.paste(terminalId, text);
        if (!isSent) return this.finish(parcel, 'sent');
        this.pasted = parcel;
        const touchedAt = this.access.touchedAt(terminalId);
        await new Promise((done) => setTimeout(done, PASTE_TAKES));
        this.pasted = undefined;
        // Dropped in the meantime, then the outcome is already known.
        if (!this.parcels.includes(parcel)) return;
        // What the person has typed behind it in the meantime is not part of the task.
        const isFine = this.access.mayWork(deviceId) && this.rests(parcel) && this.access.touchedAt(terminalId) === touchedAt;
        if (isFine) this.access.enter(terminalId);
        this.finish(parcel, isFine ? 'sent' : 'left');
    }

    private finish(parcel: Parcel, outcome: Outcome): void {
        this.parcels = this.parcels.filter((entry) => entry !== parcel);
        this.access.onDone(parcel.orderId, outcome);
    }
}
