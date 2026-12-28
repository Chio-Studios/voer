import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { readAppInfo } from '../src/main/app/bundle.ts';
import { addComment, checkDraft, createIssue, readTaskBoards, setBoardStatus, setIssueState } from '../src/main/github/github-write.ts';
import { issueNotes, IssueWatch, readNewestIssues } from '../src/main/github/issues.ts';
import { LimitWatch } from '../src/main/app/limits.ts';
import { shortcutFile } from '../src/main/focus/focus-shortcut.ts';
import { MacFocus } from '../src/main/focus/mac-focus.ts';
import { Mails, parseMails } from '../src/main/app/mails.ts';
import { readSettings } from '../src/main/app/store.ts';
import { promptsIn } from '../src/renderer/lib/prompts.ts';
import { fencedBlocks } from '../src/shared/fences.ts';
import { isFocusing } from '../src/renderer/widgets/focus-timer.ts';
import { issueGroups, unsavedProjects } from '../src/renderer/overview/facts.ts';
import type { GitHubIssue, NewIssue } from '../src/shared/github.ts';
import type { ClaudeStatus, Project, SessionSummary } from '../src/shared/types.ts';

const folder = mkdtempSync(join(tmpdir(), 'workspace-desk-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const NOW = new Date(2026, 11, 23, 20, 0).getTime();
const status = (used: number, resetsAt: number, updatedAt = NOW) => ({ sessionId: 'a', updatedAt, fiveHours: { used, resetsAt } }) as ClaudeStatus;
const session = (title: string, weight: number) => ({ id: title, title, usage: { '2026-12-23': weight } }) as unknown as SessionSummary;

test('Limit: once at 80, once at 95, again after the reset', () => {
    const watch = new LimitWatch();
    const reset = NOW + 3600_000;
    const sessions = [session('Klein', 1), session('Groß', 9)];
    const check = (used: number, at = reset, now = NOW) => watch.check([status(used, at)], sessions, now)?.title;
    assert.equal(check(79), undefined);
    assert.deepEqual(watch.check([status(82, reset)], sessions, NOW), { title: '5-Stunden-Limit bei 82 %', text: 'Wieder frei um 21:00 Uhr. Heute am meisten verbraucht: „Groß“.' });
    assert.deepEqual([check(88), check(96), check(99)], [undefined, '5-Stunden-Limit bei 96 %', undefined]);
    assert.equal(check(81, reset + 5 * 3600_000), '5-Stunden-Limit bei 81 %');
    assert.equal(new LimitWatch().check([status(90, NOW - 1)], sessions, NOW), undefined);
    assert.equal(new LimitWatch().check([status(90, reset, NOW - 1000), status(10, reset)], sessions, NOW), undefined);
});

test('Limit: many workers at once are announced once per window, before it gets tight', () => {
    const watch = new LimitWatch();
    const reset = NOW + 3600_000;
    const workers = (amount: number) => Array.from({ length: amount }, () => ({ lead: 'a', state: 'busy', usage: {} }) as unknown as SessionSummary);
    const check = (used: number, amount: number, at = reset) => watch.checkTeam([status(used, at)], workers(amount), NOW)?.title;
    assert.deepEqual([check(59, 5), check(70, 2), check(70, 3), check(75, 4)], [undefined, undefined, '3 Worker arbeiten gleichzeitig', undefined]);
    assert.equal(check(70, 3, reset + 5 * 3600_000), '3 Worker arbeiten gleichzeitig');
});

test('Mail: account, sender, subject and errors', async () => {
    const text = '📬 Mail-Check\n\n── a@example.com — 2 ungelesen ──\n  • Steam: Angebot: 20 %\n  • Kim:\n\n── b@example.com ──\n  ✗ Login fehlgeschlagen: nein\n── Gesamt: 2 ungelesen ──';
    assert.deepEqual(parseMails(text), { mails: [{ account: 'a@example.com', from: 'Steam', subject: 'Angebot: 20 %' }], errors: ['b@example.com: Login fehlgeschlagen: nein'] });
    assert.equal((await new Mails(() => '').read(false)).isOn, false);
    const file = join(folder, 'zaehler');
    const mails = new Mails(() => `echo x >> '${file}'; echo '• Kim: Hallo'`);
    assert.equal((await mails.read(false)).mails[0]?.subject, 'Hallo');
    await mails.read(false);
    assert.equal(readFileSync(file, 'utf8'), 'x\n');
    await mails.read(true);
    assert.equal(readFileSync(file, 'utf8'), 'x\nx\n');
    await assert.rejects(new Mails(() => 'exit 3').read(false), /fehlgeschlagen/);
});

test('Prompts: only longer texts from Claude, newest first, inner blocks stay inside', () => {
    const long = (word: string) => `${word} `.repeat(40).trim();
    assert.deepEqual(fencedBlocks('````md\nA\n```sh\nls\n```\nB\n````\n```\nC\n```'), [{ language: 'md', text: 'A\n```sh\nls\n```\nB' }, { language: '', text: 'C' }]);
    const message = (from: 'user' | 'claude', text: string) => ({ at: 0, from, text });
    const found = promptsIn([message('claude', `\`\`\`\n${long('alt')}\n\`\`\``), message('user', `\`\`\`\n${long('eigen')}\n\`\`\``), message('claude', `\`\`\`bash\n${long('ls')}\n\`\`\`\n\`\`\`\nkurz\n\`\`\`\n\`\`\`text\n${long('neu')}\n\`\`\``)]);
    assert.deepEqual(found, [long('neu'), long('alt')]);
});

test('Overview: urgent things first, only projects with open work', () => {
    const issue = (repo: string, number: number, updatedAt: number, label = '') => ({ repo, number, updatedAt, labels: label ? [{ name: label, color: '' }] : [] }) as unknown as GitHubIssue;
    const groups = issueGroups([issue('a/x', 1, 5), issue('a/y', 2, 1, 'priority:high'), issue('a/y', 3, 9, 'priority:low')]);
    assert.deepEqual(groups.map(({ repo, amount, shown }) => [repo, amount, shown.map(({ number }) => number)]), [['a/y', 2, [2, 3]], ['a/x', 1, [1]]]);
    const project = (name: string, changed: number, ahead: number, lastCommitAt: number) => ({ name, changed, ahead, lastCommitAt }) as Project;
    assert.deepEqual(unsavedProjects([project('ruhig', 0, 0, 9), project('alt', 1, 0, 1), project('neu', 0, 2, 5)]).map(({ name }) => name), ['neu', 'alt']);
});

test('Setting: the mail command survives saving', () => {
    assert.deepEqual([readSettings({ mailCommand: ' mails ' }).mailCommand, readSettings({ mailCommand: 4 }).mailCommand], ['mails', '']);
});

test('App: source folder only if it exists here', () => {
    const source = join(folder, 'quelle');
    const code = join(folder, 'apps/Voer.app/Contents/Resources/app');
    for (const path of [join(source, 'scripts'), code]) mkdirSync(path, { recursive: true });
    const exe = join(folder, 'apps/Voer.app/Contents/MacOS/Voer');
    writeFileSync(join(code, 'package.json'), JSON.stringify({ source, commit: 'abc1234' }));
    assert.deepEqual(readAppInfo(exe, code), { bundle: join(folder, 'apps/Voer.app'), source: '', isSourceGone: true, commit: 'abc1234', version: '', isDebuggable: false });
    writeFileSync(join(source, 'scripts/make-app.mjs'), '');
    assert.equal(readAppInfo(exe, code).source, source);
    assert.equal('isSourceGone' in readAppInfo(exe, code), false);
    assert.equal(readAppInfo('/x/Electron.app/Contents/MacOS/Electron', source).bundle, '');
});

test('Pictures at the Claude window: on until switched off', () => {
    assert.equal(readSettings({}).showShots, true);
    assert.equal(readSettings({ showShots: false }).showShots, false);
    assert.equal(readSettings({ showShots: 'nein' }).showShots, true);
});

const newIssue = (repo: string, number: number, isOpen = true): NewIssue => ({ repo, number, title: `Titel ${number}`, url: `https://x/${repo}/${number}`, author: 'kim', isOpen });

test('New issues: nothing the first time, then only new ones, also after a restart', () => {
    const path = join(folder, 'issues.json');
    const watch = new IssueWatch(path);
    const see = (from: IssueWatch, repo: string, ...issues: NewIssue[]) => from.check(new Map([[repo, issues]])).map(({ number }) => number);
    assert.deepEqual(see(watch, 'a/b', newIssue('a/b', 7), newIssue('a/b', 5)), []);
    assert.deepEqual(see(watch, 'a/leer'), []);
    assert.deepEqual(see(watch, 'a/b', newIssue('a/b', 10), newIssue('a/b', 9, false), newIssue('a/b', 8), newIssue('a/b', 7)), [8, 10]);
    assert.deepEqual(see(watch, 'a/b', newIssue('a/b', 10)), []);
    const later = new IssueWatch(path);
    assert.deepEqual(see(later, 'a/b', newIssue('a/b', 11), newIssue('a/b', 10)), [11]);
    assert.deepEqual(see(later, 'a/leer', newIssue('a/leer', 1)), [1]);
    assert.deepEqual(see(later, 'c/neu', newIssue('c/neu', 90)), []);
    later.know('a/b', 13);
    assert.deepEqual(see(later, 'a/b', newIssue('a/b', 13), newIssue('a/b', 12)), [12]);
    later.forget();
    assert.deepEqual(see(new IssueWatch(path), 'a/b', newIssue('a/b', 20)), []);
});

test('Messages about issues: one by one, many at once summed up', () => {
    assert.deepEqual(issueNotes([newIssue('a/b', 1)]).map(({ title, text }) => [title, text]), [['Neues Issue in b', '#1 Titel 1, von kim']]);
    assert.deepEqual(issueNotes([1, 2, 3, 4].map((number) => newIssue(number > 2 ? 'a/c' : 'a/b', number))).map(({ title, text }) => [title, text]), [['4 neue Issues', 'b, c']]);
});

test('Creating an issue: gh gets the text literally, errors come in plain words', async () => {
    assert.throws(() => checkDraft({ repo: 'a/fremd', title: 'x', body: '', labels: [] }, ['a/b']), /nicht schreiben/);
    assert.throws(() => checkDraft({ repo: 'a/b', title: '  ', body: '', labels: [] }, ['a/b']), /Titel/);
    const bin = join(folder, 'bin');
    mkdirSync(bin, { recursive: true });
    const log = join(folder, 'gh.json');
    const fake = (body: string) => writeFileSync(join(bin, 'gh'), `#!${process.execPath}\nconst fs = require('fs');\n${body}`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    try {
        fake(`fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));console.log(JSON.stringify({ number: 4, title: 'Neu', html_url: 'https://x/4', created_at: '2026-12-24T10:00:00Z', updated_at: '2026-12-24T10:00:00Z', labels: [{ name: 'bug', color: 'ff0000' }] }))`);
        const draft = checkDraft({ repo: 'a/b', title: ' Neu\nhier ', body: '@/etc/hosts\n$(ls)', labels: ['bug'] }, ['a/b']);
        const made = await createIssue(draft, 'kim');
        assert.deepEqual([made.number, made.repo, made.labels[0]?.color], [4, 'a/b', '#ff0000']);
        assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')), ['api', '--method', 'POST', 'repos/a/b/issues', '-f', 'title=Neu hier', '-f', 'body=@/etc/hosts\n$(ls)', '-f', 'labels[]=bug']);
        fake(`console.error('gh: Issues has been disabled in this repository. (HTTP 410)');process.exit(1)`);
        await assert.rejects(createIssue(draft, 'kim'), /ausgeschaltet/);
        fake(`console.log(JSON.stringify({ data: { r0: { nameWithOwner: 'a/b', issues: { nodes: [{ number: 3, title: 'T', url: 'u', state: 'CLOSED', author: null }] } }, r1: null } }))`);
        assert.deepEqual([...(await readNewestIssues(['a/b', 'a/weg', 'kein repo']))], [['a/b', [{ repo: 'a/b', number: 3, title: 'T', url: 'u', author: '', isOpen: false }]]]);
    } finally {
        process.env.PATH = path;
    }
});

/** A Mac with a focus that the person can change too. */
function fakeMac(current = '') {
    const mac = { current, asked: [] as string[] };
    const ask = async (word: string) => {
        mac.asked.push(word);
        if (word === 'on') mac.current = 'Nicht stören';
        if (word === 'off') mac.current = '';
        return mac.current;
    };
    return { mac, ask };
}

test('Mac focus: goes on with the focus time and off afterwards, the person’s own stays untouched', async () => {
    const path = join(folder, 'fokus.json');
    const { mac, ask } = fakeMac();
    const focus = new MacFocus(path, ask);
    await focus.want(false);
    assert.deepEqual(mac.asked, []);
    await focus.want(true);
    assert.deepEqual([mac.current, focus.isBusyOrHeld], ['Nicht stören', true]);
    await focus.want(false);
    assert.deepEqual([mac.current, focus.isBusyOrHeld], ['', false]);

    mac.current = 'Arbeiten';
    await focus.want(true);
    await focus.want(false);
    assert.equal(mac.current, 'Arbeiten');

    mac.current = '';
    await focus.want(true);
    mac.current = 'Schlafen';
    await focus.want(false);
    assert.equal(mac.current, 'Schlafen');
});

test('Mac focus: the next start cleans up after a crash, start and cancel don’t overtake each other', async () => {
    const path = join(folder, 'fokus-absturz.json');
    const { mac, ask } = fakeMac();
    await new MacFocus(path, ask).want(true);
    await new MacFocus(path, ask).want(false);
    assert.equal(mac.current, '');

    await new MacFocus(path, ask).want(true);
    mac.current = '';
    const next = new MacFocus(path, ask);
    await next.want(true);
    assert.equal(mac.current, 'Nicht stören');
    void next.want(false);
    void next.want(true);
    await next.want(false);
    assert.equal(mac.current, '');

    const broken = new MacFocus(join(folder, 'fokus-fehlt.json'), () => Promise.reject(new Error('fehlt')));
    await assert.rejects(broken.want(true), /fehlt/);
    assert.equal(broken.isBusyOrHeld, false);
});

test('Focus time only runs while the work phase counts', () => {
    const timer = { phase: 'focus' as const, endsAt: NOW + 1000, left: 0, rounds: 0, day: '' };
    assert.deepEqual([isFocusing(timer, NOW), isFocusing(timer, NOW + 1000), isFocusing({ ...timer, endsAt: 0 }, NOW), isFocusing({ ...timer, phase: 'pause' }, NOW), isFocusing(undefined, NOW)], [true, false, false, false, false]);
    assert.ok(['dnd.set', 'dnd.getfocus'].every((name) => shortcutFile().includes(`is.workflow.actions.${name}`)));
});

test('Comment, closing and roadmap status: exactly one call, unknown things never reach GitHub', async () => {
    const bin = join(folder, 'bin-write');
    mkdirSync(bin, { recursive: true });
    const log = join(folder, 'gh-write.json');
    const status = `{ id: 'F', options: [{ id: 'o1', name: 'Offen', color: 'GRAY' }, { id: 'o2', name: 'Fertig', color: 'GREEN' }] }`;
    writeFileSync(join(bin, 'gh'), `#!${process.execPath}
const fs = require('fs'), args = process.argv.slice(2), all = args.join(' ');
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (all.includes('/comments')) console.log(JSON.stringify({ body: 'Hallo', created_at: '2026-12-24T10:00:00Z', user: { login: 'kim' } }));
else if (all.includes('PATCH')) console.log('{}');
else if (all.includes('mutation')) console.log(JSON.stringify({ data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'I' } } } }));
else if (all.includes('projectItems')) console.log(JSON.stringify({ data: { repository: { issueOrPullRequest: { projectItems: { nodes: [{ id: 'I', isArchived: false, project: { id: 'P', title: 'Plan', closed: false, field: ${status} }, fieldValueByName: null }, { id: 'J', isArchived: false, project: { id: 'Q', title: 'Alt', closed: true, field: ${status} } }] } } } } }));
else console.log(JSON.stringify({ data: { node: { field: ${status} } } }));`, { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    const calls = () => readFileSync(log, 'utf8').trim().split('\n').map((line): string[] => JSON.parse(line));
    const task = { kind: 'issue' as const, repo: 'a/b', number: 7, title: 'x' };
    try {
        assert.equal((await addComment(task, ' @/etc/hosts ')).author, 'kim');
        await setIssueState(task, 'not_planned');
        assert.deepEqual(calls(), [
            ['api', '--method', 'POST', 'repos/a/b/issues/7/comments', '-f', 'body=@/etc/hosts'],
            ['api', '--method', 'PATCH', 'repos/a/b/issues/7', '-f', 'state=closed', '-f', 'state_reason=not_planned'],
        ]);
        await assert.rejects(addComment(task, '  '), /leer/);
        await assert.rejects(setIssueState({ ...task, kind: 'pull' }, 'completed'), /nur bei Issues/);
        await assert.rejects(setBoardStatus({ board: 'P', item: 'I"', option: 'o1' }), /Unbekannt/);
        assert.equal(calls().length, 2);
        const places = await readTaskBoards(task);
        assert.deepEqual(places.map(({ title, option, options }) => [title, option, options.length]), [['Plan', '', 2]]);
        await assert.rejects(setBoardStatus({ board: 'P', item: 'I', option: 'weg' }), /gibt es auf der Roadmap nicht mehr/);
        assert.ok(!calls().some((args) => args.join(' ').includes('mutation')));
        await setBoardStatus({ board: 'P', item: 'I', option: 'o2' });
        assert.ok(calls().at(-1)?.includes('option=o2') && calls().at(-1)?.includes('field=F'));
    } finally {
        process.env.PATH = path;
    }
});

test('Bars: automatic until someone chooses, unknown values don’t count', () => {
    assert.equal(readSettings({}).bars, 'auto');
    assert.equal(readSettings({ bars: 'compact' }).bars, 'compact');
    assert.equal(readSettings({ bars: 'riesig' }).bars, 'auto');
});
