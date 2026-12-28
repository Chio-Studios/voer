/*
 * Checks files between two real apps: `pnpm build`, then `node scripts/check-files.mjs [folder for pictures]`.
 * Runs invisibly with made-up data in throwaway folders, the installed app is not touched.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { check, isConnected, pairBoth, runChecks, sides, start } from './two-apps.mjs';

const put = (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
};

await runChecks(80_000, async () => {
    await Promise.all([start('Studio', 9435, 'de'), start('Desk', 9436, 'de')]);
    sides.sort((a, b) => b.name.localeCompare(a.name));
    const [here, there] = sides;
    const knowledge = (side) => join(side.home, 'Developer/knowledge');
    const naming = ['# Naming', '', 'Names say what something is for.', '', '- Functions begin with a verb', '- Booleans begin with is or has'];
    put(join(knowledge(here), 'guides/naming.md'), `${[...naming, '- No abbreviations'].join('\n')}\n`);
    put(join(knowledge(there), 'guides/naming.md'), `${naming.join('\n')}\n`);
    put(join(knowledge(here), 'guides/testing.md'), '# Testing\n\nOne test per behavior.\n');
    put(join(knowledge(here), 'skills/release/SKILL.md'), '---\nname: release\n---\nBuild, check, publish.\n');
    put(join(knowledge(here), '.env'), 'NOTHING=here');
    put(join(knowledge(there), 'private/diary.md'), 'Nobody else reads this.\n');
    put(join(there.home, '.claude/CLAUDE.md'), 'Answer briefly.\n');
    await pairBoth(here, there);
    check('connected', (await here.until(isConnected)) && (await there.until(isConnected)));
    const idOn = (side) => side.run(`workspace.request('devicesState').then((state) => state.devices[0].id)`);
    const [thereId, hereId] = [await idOn(here), await idOn(there)];
    const shared = await here.run(`workspace.request('sharesOn', '${thereId}')`);
    check('nothing is shared at first', shared.folders.length === 0 && !shared.hasRules, shared);

    await there.run(`workspace.request('saveShare', '${hereId}', { folder: ${JSON.stringify(knowledge(there))}, canRead: true, canWrite: true, includes: [], excludes: [] })`);
    const button = (scope, words) => `[...document.querySelectorAll('${scope} button')].find((entry) => entry.textContent.includes('${words}'))`;
    await there.until(`!!document.querySelector('.share-list code')`);
    await there.run(`${button('.share-list', 'Ändern')}.click()`);
    check('private folders are named and not ticked', await there.until(`document.querySelector('.share-private code')?.textContent === 'private' && !document.querySelector('.share-private input').checked`), await there.run(`document.querySelector('.share-form')?.innerText`));
    await there.run(`document.querySelector('.share-form').scrollIntoView({ block: 'center' })`);
    await there.picture('f1-share');

    await here.run(`${button('.settings-page', 'Dateien übertragen')}.click()`);
    await here.until(`!!document.querySelector('.files-between .route')`);
    check('it says which way it goes', await here.run(`document.querySelector('.route strong').textContent === 'Studio → Desk'`));
    await here.until(`!!${button('.files-between', 'Vergleichen')}`);
    await here.run(`${button('.files-between', 'Vergleichen')}.click()`);
    const plan = `document.querySelector('.plan-rows')?.innerText ?? ''`;
    check('the comparison names new and different files', await here.until(`/testing.md/.test(${plan}) && /neu/.test(${plan}) && /verschieden/.test(${plan})`), await here.run(plan));
    const isChosen = (path) => `[...document.querySelectorAll('.plan-rows li')].find((row) => row.textContent.includes('${path}')).querySelector('input')`;
    check('only new, harmless ones are chosen', await here.run(`${isChosen('testing.md')}.checked && !${isChosen('naming.md')}.checked && !${isChosen('SKILL.md')}.checked`));
    await here.run(`${isChosen('naming.md')}.click(); ${isChosen('SKILL.md')}.click(); document.querySelector('.withheld').open = true`);
    const all = `document.querySelector('.plan-rows li')`;
    check('the tick for several says which files it means', await here.run(`${all}.textContent.trim() === '2 Dateien auf einmal, 1 weitere nur einzeln (steuert Claude oder lässt sich ausführen)'`), await here.run(`${all}.textContent`));
    await here.run(`${all}.querySelector('input').click()`);
    check('and leaves alone what was ticked one by one', await here.until(`!${isChosen('naming.md')}.checked && !${isChosen('testing.md')}.checked && ${isChosen('SKILL.md')}.checked`));
    await here.run(`${all}.querySelector('input').click()`);
    await here.until(`${isChosen('naming.md')}.checked`);
    check('keys are named and stay', await here.until(`/\\.env/.test(document.querySelector('.withheld').innerText)`));
    await here.picture('f2-plan');
    await here.run(`${button('.files-between', 'schicken')}.click()`);
    check('everything waits over there', await here.until(`/0 abgelegt, 3 warten/.test(document.querySelector('.files-between')?.innerText)`), await here.run(`document.querySelector('.files-between')?.innerText`));
    check('and nothing has changed there yet', !existsSync(join(knowledge(there), 'guides/testing.md')) && !readFileSync(join(knowledge(there), 'guides/naming.md'), 'utf8').includes('abbreviations'));

    const hint = `document.querySelector('.header-status .devices-hint[data-connected]')`;
    check('the header there says that something waits', await there.until(`${hint}?.textContent.trim() === '3'`));
    await there.run(`${hint}.click()`);
    const row = (path) => `[...document.querySelectorAll('.tray-rows > li')].find((entry) => entry.textContent.includes('${path}'))`;
    await there.until(`!!${row('naming.md')}`);
    await there.run(`${row('naming.md')}.querySelector('button[aria-expanded]').click()`);
    check('the difference is shown before the decision', await there.until(`/No abbreviations/.test(${row('naming.md')}.querySelector('.line.add')?.textContent)`), await there.run(`${row('naming.md')}.innerText`));
    await there.picture('f3-tray');
    await there.run(`${row('naming.md')}.querySelector('.tray-decision .primary').click()`);
    check('replaced after the click', await there.until(`!${row('naming.md')}`) && readFileSync(join(knowledge(there), 'guides/naming.md'), 'utf8').includes('abbreviations'));
    await there.run(`[...document.querySelectorAll('.files-between > header .choice button')].at(-1).click()`);
    check('the history has it, with a way back', await there.until(`/übernommen/.test(document.querySelector('.tray-rows')?.innerText) && !!${button('.tray-rows', 'zurückholen')}`), await there.run(`document.querySelector('.files-between')?.innerText`));
    await there.picture('f4-history');

    await there.run(`workspace.request('setShares', '${hereId}', { hasRules: true })`);
    const rules = await here.run(`workspace.request('planTransfer', { direction: 'in', deviceId: '${thereId}', folder: 'rules', target: '' })`);
    check('rules can be compared once allowed', rules.files.some(({ path, isSteering }) => path === 'CLAUDE.md' && isSteering), rules);
    await here.run(`workspace.request('transferFiles', { direction: 'in', deviceId: '${thereId}', folder: 'rules', target: '' }, ['CLAUDE.md'])`);
    const tray = await here.run(`workspace.request('sharesState').then((state) => state.tray)`);
    check('and fetched they wait here as well', tray[0]?.place === join(here.home, '.claude/CLAUDE.md') && !existsSync(join(here.home, '.claude/CLAUDE.md')), tray);
});
