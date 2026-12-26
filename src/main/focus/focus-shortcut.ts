import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../lib/run.ts';
import { findTool } from '../lib/tools.ts';

/** It appears under this name in the “Shortcuts” app. */
export const SHORTCUT = 'Vör Focus';
const shortcuts = () => findTool('shortcuts') ?? '/usr/bin/shortcuts';
const RUN_WITHIN = 20_000;
const [ASK, TURN_ON, TURN_OFF] = ['state', 'on', 'off'] as const;
export type FocusWord = typeof ASK | typeof TURN_ON | typeof TURN_OFF;

type Plist = string | number | boolean | Plist[] | { [key: string]: Plist };

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function toXml(value: Plist): string {
    if (typeof value === 'string') return `<string>${escaped(value)}</string>`;
    if (typeof value === 'number') return `<integer>${value}</integer>`;
    if (typeof value === 'boolean') return value ? '<true/>' : '<false/>';
    if (Array.isArray(value)) return `<array>${value.map(toXml).join('')}</array>`;
    return `<dict>${Object.entries(value).map(([key, entry]) => `<key>${escaped(key)}</key>${toXml(entry)}`).join('')}</dict>`;
}

const [WORD, FIRST, SECOND, NOW] = ['6F0C5A52-52B1-4C3C-9C5E-0D7B8C1A0001', '6F0C5A52-52B1-4C3C-9C5E-0D7B8C1A0002', '6F0C5A52-52B1-4C3C-9C5E-0D7B8C1A0003', '6F0C5A52-52B1-4C3C-9C5E-0D7B8C1A0004'];
const IS = 4;
const action = (name: string, parameters: { [key: string]: Plist }): Plist => ({ WFWorkflowActionIdentifier: `is.workflow.actions.${name}`, WFWorkflowActionParameters: parameters });
const attachment = (value: { [key: string]: Plist }): Plist => ({ Value: value, WFSerializationType: 'WFTextTokenAttachment' });
const when = (group: string, word: string) => action('conditional', { GroupingIdentifier: group, WFControlFlowMode: 0, WFCondition: IS, WFConditionalActionString: word, WFInput: { Type: 'Variable', Variable: attachment({ Type: 'ActionOutput', OutputUUID: WORD, OutputName: 'Text' }) } });
const otherwise = (group: string) => action('conditional', { GroupingIdentifier: group, WFControlFlowMode: 1 });
const end = (group: string) => action('conditional', { GroupingIdentifier: group, WFControlFlowMode: 2 });
// Only the identifier, because with a name macOS searches for exactly that and finds it in one language only.
const MODE = { Identifier: 'com.apple.donotdisturb.mode.default' };

/** “on” and “off” switch “Do Not Disturb”, any other word changes nothing. The answer is always the name of the focus that is on afterwards. */
export function shortcutFile(): string {
    const workflow: Plist = {
        WFWorkflowActions: [
            action('detect.text', { UUID: WORD, WFInput: attachment({ Type: 'ExtensionInput' }) }),
            when(FIRST, TURN_ON),
            action('dnd.set', { Operation: 'Turn', Enabled: 1, AssertionType: 'Turned Off', FocusModes: MODE }),
            otherwise(FIRST),
            when(SECOND, TURN_OFF),
            action('dnd.set', { Operation: 'Turn', Enabled: 0, FocusModes: MODE }),
            end(SECOND),
            end(FIRST),
            action('dnd.getfocus', { UUID: NOW }),
            action('output', { WFOutput: { Value: { string: '\uFFFC', attachmentsByRange: { '{0, 1}': { Type: 'ActionOutput', OutputUUID: NOW, OutputName: 'Focus' } } }, WFSerializationType: 'WFTextTokenString' } }),
        ],
        WFWorkflowClientVersion: '2607.0.3',
        WFWorkflowMinimumClientVersion: 900,
        WFWorkflowMinimumClientVersionString: '900',
        WFWorkflowIcon: { WFWorkflowIconStartColor: 463140863, WFWorkflowIconGlyphNumber: 59446 },
        WFWorkflowImportQuestions: [],
        WFWorkflowTypes: [],
        WFWorkflowInputContentItemClasses: ['WFStringContentItem', 'WFGenericFileContentItem'],
        WFWorkflowOutputContentItemClasses: ['WFStringContentItem'],
        WFWorkflowHasShortcutInputVariables: true,
    };
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${toXml(workflow)}</plist>\n`;
}

export async function hasShortcut(tool = shortcuts()): Promise<boolean> {
    return (await run(tool, ['list'])).split('\n').some((line) => line.trim() === SHORTCUT);
}

/** Builds the shortcut and signs it on this Mac, macOS does not accept it without a signature. */
export async function signedShortcut(folder: string, tool = shortcuts()): Promise<string> {
    mkdirSync(folder, { recursive: true });
    const [plain, signed] = [join(folder, 'unsigned.shortcut'), join(folder, `${SHORTCUT}.shortcut`)];
    writeFileSync(plain, shortcutFile());
    try {
        await run('/usr/bin/plutil', ['-convert', 'binary1', plain]);
        await run(tool, ['sign', '--mode', 'people-who-know-me', '--input', plain, '--output', signed], { timeout: 30_000 });
    } finally {
        rmSync(plain, { force: true });
    }
    return signed;
}

/** Sends a word to the shortcut and gets back the name of the active focus, empty if none is on. */
export async function askShortcut(word: FocusWord, folder: string, tool = shortcuts()): Promise<string> {
    mkdirSync(folder, { recursive: true });
    const input = join(folder, 'word.txt');
    writeFileSync(input, word);
    const answer = await run(tool, ['run', SHORTCUT, '--input-path', input, '--output-path', '-', '--output-type', 'public.utf8-plain-text'], { timeout: RUN_WITHIN });
    return answer.trim();
}
