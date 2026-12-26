import { t } from '../texts/index.ts';
import type { BackgroundShell, SessionSummary } from './types.ts';

/** `writing`: Claude is saving its progress. `review`: the follow-up prompt is there. `clearing`: `/clear` is running. */
export type RelayStage = 'writing' | 'review' | 'clearing' | 'failed';

/** A handoff to a fresh session in the same window. */
export interface Relay {
    terminalId: string;
    stage: RelayStage;
    prompt: string;
    /** What the person has to know about it, for example why it does not continue. */
    note: string;
}

/** From this percentage of context on the button stands out. */
export const RELAY_AT = 70;

/** The built-in task, in the person's language. */
export const builtInRelay = () => t.lib.relayRequest;

/** What of this session is still working, in words. Empty if nothing is running. */
export function stillRunning(sessionId: string | undefined, sessions: SessionSummary[], shells: BackgroundShell[]): string {
    const workers = sessions.filter((session) => session.lead === sessionId && session.state === 'busy').length;
    const commands = shells.filter((shell) => shell.sessionId === sessionId).length;
    return [...(workers > 0 ? [t.lib.workers(workers)] : []), ...(commands > 0 ? [t.lib.backgroundCommands(commands)] : [])].join(t.lib.and);
}
