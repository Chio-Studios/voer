import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ClaudeAsking } from '../../shared/devices.ts';
import { isFields } from '../lib/fields.ts';
import { readJson } from '../lib/json-file.ts';

const MODES: Record<string, ClaudeAsking['how']> = { bypassPermissions: 'never', auto: 'rarely', acceptEdits: 'commands', default: 'asks', manual: 'asks', plan: 'asks', dontAsk: 'asks' };
/** Matches the arguments that a window really gets, Vör itself adds none of these. */
const SKIPS = '--dangerously-skip-permissions';
const MODE = '--permission-mode';

function modeOf(args: string[]): string | undefined {
    if (args.includes(SKIPS)) return 'bypassPermissions';
    const at = args.findLastIndex((entry) => entry === MODE || entry.startsWith(`${MODE}=`));
    return at < 0 ? undefined : args[at] === MODE ? args[at + 1] : args[at]?.slice(MODE.length + 1);
}

/** Whether Claude asks on this computer before it does something. Only read: the person decides that, for every session alike. */
export function claudeAsking(args: string[], folder = join(homedir(), '.claude')): ClaudeAsking {
    const inArgs = modeOf(args);
    if (inArgs) return { how: MODES[inArgs] ?? 'unknown', from: 'voer' };
    const saved = readJson(join(folder, 'settings.json'));
    const permissions = isFields(saved) && isFields(saved.permissions) ? saved.permissions : {};
    const { defaultMode: mode, disableAutoMode } = permissions;
    if (typeof mode === 'string' && !(mode === 'auto' && disableAutoMode === 'disable')) return { how: MODES[mode] ?? 'unknown', from: 'claude' };
    // Whoever has set nothing gets the auto mode since Claude Code 2.1.283, older ones do not run here.
    return { how: disableAutoMode === 'disable' ? 'asks' : 'rarely', from: 'claude' };
}
