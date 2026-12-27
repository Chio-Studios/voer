/** How long the processes may clean up before they are ended for good. Databases and virtual machines need more than a moment. */
const PATIENCE = 20_000;
const LAST_LOOKS = 1000;
const LOOK_EVERY = 200;

export interface LeftoverSteps {
    look: () => Promise<number[]>;
    kill: (pid: number, signal: NodeJS.Signals) => void;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
}

/** Ends everything the app has started and waits until it is really gone. Returns what could not be ended. */
export async function endLeftovers({ look, kill, sleep, now }: LeftoverSteps): Promise<number[]> {
    const begun = now();
    const asked = new Set<number>();
    for (;;) {
        const left = await look();
        const waited = now() - begun;
        if (left.length === 0 || waited > PATIENCE + LAST_LOOKS) return left;
        for (const pid of left) {
            const isFinal = waited > PATIENCE;
            if (asked.has(pid) && !isFinal) continue;
            asked.add(pid);
            try {
                kill(pid, isFinal ? 'SIGKILL' : 'SIGTERM');
            } catch {
                continue;
            }
        }
        await sleep(LOOK_EVERY);
    }
}
