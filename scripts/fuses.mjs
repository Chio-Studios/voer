/*
 * Turns off what other programs on the computer could use to run their own code in the name of this app: starting it as plain Node,
 * NODE_OPTIONS and --inspect. Electron keeps these switches as single characters behind a fixed mark in its library.
 * The meaning of each place: https://github.com/electron/fuses/blob/main/src/config.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARK = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');
const [OFF, ON] = [0x30, 0x31];
const FUSES = ['RunAsNode', 'CookieEncryption', 'NodeOptions', 'NodeCliInspect', 'AsarIntegrity', 'OnlyLoadAppFromAsar', 'BrowserV8Snapshot', 'FileProtocolExtraPrivileges', 'WasmTrapHandlers'];
const TURNED_OFF = ['RunAsNode', 'NodeOptions', 'NodeCliInspect'];

/** On Windows everything is in the program itself. */
const libraryOf = (app) => (app.endsWith('.exe') ? app : join(app, 'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework'));

function placeOf(data) {
    const at = data.indexOf(MARK);
    const start = at + MARK.length;
    // After an update of Electron the list may be longer or mean something else. Better no app than one that is only believed to be safe.
    if (at < 0 || data.indexOf(MARK, start) >= 0 || data[start] !== 1 || data[start + 1] !== FUSES.length) throw new Error('Electron has changed its fuses, please check scripts/fuses.mjs.');
    return start + 2;
}

export function readFuses(app) {
    const data = readFileSync(libraryOf(app));
    const first = placeOf(data);
    return Object.fromEntries(FUSES.map((name, index) => [name, data[first + index] === ON]));
}

export function setFuses(app) {
    const path = libraryOf(app);
    const data = readFileSync(path);
    const first = placeOf(data);
    for (const name of TURNED_OFF) data[first + FUSES.indexOf(name)] = OFF;
    writeFileSync(path, data);
}
