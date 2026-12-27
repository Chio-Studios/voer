import { system } from '../../shared/platform.ts';
import { language } from '../../texts/index.ts';
import { spellKeys } from '../../texts/windows.ts';

type Pressed = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'target'>;

const isWindows = () => system() === 'windows';
const isInTerminal = (target: EventTarget | null) => target !== null && 'closest' in target && (target as Element).closest('.xterm') !== null;

/** The key for shortcuts: ⌘ on the Mac, Ctrl on Windows. */
export const hasMainKey = ({ ctrlKey, metaKey }: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey'>): boolean => (isWindows() ? ctrlKey : metaKey);

/**
 * The key of a shortcut of the app, `undefined` if it is none. On Windows Ctrl and a letter belong to the shell as long as the
 * cursor is in a terminal, there the app wants Shift as well. AltGr reports itself as Ctrl and Alt and writes ordinary characters.
 */
export function appKey(event: Pressed): string | undefined {
    const { key, altKey, shiftKey } = event;
    if (!hasMainKey(event) || altKey) return undefined;
    // On many keyboards + is only there with Shift.
    if (!isWindows()) return event.ctrlKey || (shiftKey && !/^[+=-]$/.test(key)) ? undefined : key;
    if (event.metaKey) return undefined;
    const isLetter = /^[a-z]$/i.test(key);
    if (isLetter && isInTerminal(event.target) && !shiftKey) return undefined;
    return isLetter ? key.toLowerCase() : key;
}

/** What a shortcut looks like as a made-up key press. */
export const pressOf = (key: string): KeyboardEventInit => ({ key, ...(isWindows() ? { ctrlKey: true } : { metaKey: true }) });

/** Written as on the Mac, shown as on this system. */
export const keys = (text: string): string => spellKeys(text, language());
