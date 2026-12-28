/*
 * Looks for what must not become public: keys, addresses, personal paths, private names, picture metadata.
 *   node scripts/check-public.mjs                 the tracked files, without the internal documents
 *   node scripts/check-public.mjs --final         additionally the history and everything that has to be done before publishing
 *   node scripts/check-public.mjs <folder>        a built app or any other folder
 * Ends with 1 as soon as something is found. The private names are in a file of their own that is never published.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const isFinal = process.argv.includes('--final');
const folder = process.argv.slice(2).find((entry) => !entry.startsWith('--'));
const INTERNAL = /^(docs\/(?!images\/)|notes(\/|$))/;
const NAME_LISTS = ['notes/plans/private-names.txt'].map((path) => join(root, path));
const OLD_REPO = 'unfloned/workspace-app';
/** `docs/info.md` also is the example file of a test. */
const INTERNAL_LINK = /(?<!\/shop\/)docs\/(?:[a-z]+\.md|plans\/)/g;

const KEYS = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/=]{20}/g, 'private key'],
    [/\b(gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,})/g, 'GitHub key'],
    [/\bsk-(ant-|proj-|live-)?[A-Za-z0-9_-]{32,}/g, 'API key'],
    [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, 'AWS key'],
    [/\bAIza[A-Za-z0-9_-]{35}\b/g, 'Google key'],
    [/\bxox[abprs]-[A-Za-z0-9-]{20,}/g, 'Slack key'],
    [/\b(npm_[A-Za-z0-9]{36}|glpat-[A-Za-z0-9_-]{20}|hf_[A-Za-z0-9]{34})\b/g, 'access key'],
    [/\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/g, 'JWT'],
    [/\b(?:password|passwd|secret|api_?key|token)["']?\s*[:=]\s*["'][A-Za-z0-9+/_=-]{24,}["']/gi, 'value that looks like a secret'],
];
const MAIL = /[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g;
/** The last one is GitHub itself, it signs everything that is merged there. */
const FINE_MAIL = /@(?:[\w-]+\.)*example\.(?:com|org|net)$|^git@|@\dx\.\w+$|@users\.noreply\.github\.com$|^noreply@github\.com$/i;
const HOME = /\/Users\/([A-Za-z][\w.-]+)/g;
const PICTURE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.heic']);

/** Merged on GitHub with the public details of the account before the hidden address was set for merges. Decided to stay, because rewriting `main` would be worse. */
const KNOWN_AUTHOR = '25e181cbc7e156c68d763cd105ce1b236fa4614b';

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const gitValue = (name) => {
    try {
        return git('config', name).trim();
    } catch {
        return '';
    }
};

const errors = [];
const hints = [];
const signed = new Set();
const say = (list, place, what, found) => list.push(`${place}: ${what}${found ? `: ${found.replace(/\s+/g, ' ').slice(0, 90)}` : ''}`);

const listed = NAME_LISTS.find((path) => existsSync(path));
const lines = listed ? readFileSync(listed, 'utf8').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#')) : [];
if (!listed) say(isFinal ? errors : hints, 'names', 'the list of private names is missing, names are not checked');
// Whoever commits with the hidden address of GitHub shows the account name on purpose.
const isPublicAccount = gitValue('user.email').endsWith('@users.noreply.github.com');
// On a build server the user is called “runner” and nothing personal is there.
const own = process.env.CI ? [] : [basename(homedir()), ...(isPublicAccount ? [] : [gitValue('user.email'), gitValue('user.name')])].filter((name) => name.length > 3);
const escaped = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Short names are also parts of ordinary words.
const nameTest = (names) => (names.length > 0 ? new RegExp(`(?<![a-z])(?:${names.map((name) => escaped(name) + (name.length < 6 ? '(?![a-z])' : '')).join('|')})`, 'gi') : undefined);
// The law wants the owner next to the name of the company, only this exact wording is fine.
const wordings = lines.filter((line) => line.startsWith('=')).map((line) => line.slice(1));
const forbidden = nameTest([...own, ...lines.filter((line) => !/^[?=]/.test(line))]);
const reported = nameTest(lines.filter((line) => line.startsWith('?')).map((line) => line.slice(1)));

function lineOf(text, index) {
    return text.slice(0, index).split('\n').length;
}

function checkText(place, text, isBinary = false) {
    const at = (index) => (isBinary ? place : `${place}:${lineOf(text, index)}`);
    for (const [pattern, what] of KEYS) for (const match of text.matchAll(pattern)) say(errors, at(match.index), what, `${match[0].slice(0, 8)}…`);
    // “runner” is the build server of the packages we ship.
    for (const match of text.matchAll(HOME)) if (!['Shared', 'runner'].includes(match[1])) say(errors, at(match.index), 'home folder', match[0]);
    if (forbidden) {
        for (const match of text.matchAll(forbidden)) {
            if (wordings.some((wording) => text.slice(Math.max(0, match.index - wording.length), match.index + wording.length).includes(wording))) continue;
            // The signature of a finished app names its developer, that cannot be avoided.
            if (folder && (isBinary || place.includes('_CodeSignature/'))) signed.add(match[0]);
            else say(errors, at(match.index), 'private name', match[0]);
        }
    }
    // Licenses of other people contain their addresses.
    if (!isBinary && !(folder && /licen[cs]e/i.test(place))) for (const match of text.matchAll(MAIL)) if (!FINE_MAIL.test(match[0])) say(errors, at(match.index), 'mail address', match[0]);
}

/** Text that a program has written into the picture, and everything with camera data. */
function checkPicture(path, data) {
    if (data.toString('latin1', 1, 4) !== 'PNG') {
        for (const mark of ['Exif\0', 'http://ns.adobe.com/xap', 'Photoshop 3.0', 'EXIF', 'XMP ']) if (data.includes(mark, 0, 'latin1')) say(errors, path, 'picture metadata', mark);
        return;
    }
    for (let at = 8; at + 8 <= data.length; ) {
        const length = data.readUInt32BE(at);
        const kind = data.toString('latin1', at + 4, at + 8);
        const body = data.subarray(at + 8, at + 8 + length);
        if (['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME'].includes(kind)) say(errors, path, `picture metadata ${kind}`, body.toString('latin1').replace(/[^\x20-\x7e]+/g, ' '));
        if (kind === 'iCCP') checkText(path, inflateSync(body.subarray(body.indexOf(0) + 2)).toString('latin1').replaceAll('\0', ''), true);
        at += length + 12;
    }
}

function filesIn(path) {
    return readdirSync(path, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

const tracked = folder ? [] : git('ls-files', '-z').split('\0').filter((path) => path && !INTERNAL.test(path));
const files = folder ? filesIn(resolve(folder)) : tracked.map((path) => join(root, path));
const allowedNames = new Map();
let checked = 0;
for (const file of files) {
    if (lstatSync(file, { throwIfNoEntry: false })?.isFile() !== true) continue;
    const place = folder ? file.slice(resolve(folder).length + 1) : file.slice(root.length + 1);
    checkText(place, basename(file) === place ? place : `${place}`, true);
    const data = readFileSync(file);
    const isBinary = data.subarray(0, 8000).includes(0);
    checked++;
    if (PICTURE.has(extname(file).toLowerCase())) checkPicture(place, data);
    else checkText(place, data.toString(isBinary ? 'latin1' : 'utf8'), isBinary);
    if (folder || isBinary) continue;
    const text = data.toString('utf8');
    if (reported) for (const match of text.matchAll(reported)) allowedNames.set(match[0].toLowerCase(), new Set([...(allowedNames.get(match[0].toLowerCase()) ?? []), place]));
    if (place === 'scripts/check-public.mjs') continue;
    if (text.includes(OLD_REPO)) say(isFinal ? errors : hints, place, 'address of the old repo');
    for (const match of text.matchAll(INTERNAL_LINK)) say(isFinal ? errors : hints, `${place}:${lineOf(text, match.index)}`, 'link to an internal document', match[0]);
}

if (isFinal && !folder) {
    for (const path of git('ls-files').split('\n')) if (INTERNAL.test(path)) say(errors, path, 'internal document is still tracked');
    const log = git('log', '--all', '--format=%H%x00%an <%ae>%x00%cn <%ce>%x00%B%x01').split('\x01').map((entry) => entry.trim()).filter(Boolean);
    if (log.length > 1) say(hints, 'history', `${log.length} commits, a fresh repo starts with one`);
    for (const entry of log) {
        const [full, named, committer, message] = entry.split('\0');
        const hash = full.slice(0, 7);
        const author = full === KNOWN_AUTHOR ? '' : named;
        for (const [what, text] of Object.entries({ author, committer, message })) checkText(`commit ${hash} ${what}`, text ?? '', true);
        for (const person of new Set([author, committer])) for (const [mail] of (person ?? '').matchAll(MAIL)) if (!FINE_MAIL.test(mail)) say(errors, `commit ${hash}`, 'mail address', mail);
    }
}

for (const [name, places] of allowedNames) hints.push(`allowed name “${name}” in ${places.size} files: ${[...places].slice(0, 6).join(', ')}${places.size > 6 ? ' …' : ''}`);
if (signed.size > 0) hints.push(`programs or their signature name: ${[...signed].join(', ')}`);
for (const hint of new Set(hints)) console.log(`note   ${hint}`);
for (const error of [...new Set(errors)]) console.log(`FOUND  ${error}`);
console.log(`${checked} files checked, ${new Set(errors).size} found`);
process.exit(errors.length > 0 ? 1 : 0);
