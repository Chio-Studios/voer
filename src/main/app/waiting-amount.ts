import { waitingThere } from '../../shared/devices.ts';
import type { Snapshot } from '../../shared/types.ts';

/** The number on the app icon: sessions that need something from the person, here and on connected devices. */
export const waitingAmount = ({ sessions, remotes }: Pick<Snapshot, 'sessions' | 'remotes'>) => sessions.filter(({ state }) => state === 'asks' || state === 'done').length + waitingThere(remotes).length;
