import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { GERMAN, pickSpeech } from '../src/shared/speech.ts';
import { dateFormat, decimal } from '../src/shared/words.ts';
import { de } from '../src/texts/de/index.ts';
import { en } from '../src/texts/en/index.ts';
import { inEnglish, setSpeech, t } from '../src/texts/index.ts';

test('Language: follows the Mac or the choice', () => {
    assert.deepEqual(pickSpeech('auto', ['de-AT', 'en-US']), GERMAN);
    assert.deepEqual(pickSpeech('auto', ['fr-FR', 'de-DE']), { language: 'en', locale: 'en-GB' });
    assert.deepEqual(pickSpeech('en', ['de-DE', 'en-US']), { language: 'en', locale: 'en-US' });
    assert.deepEqual(pickSpeech('de', ['en-US']), GERMAN);
});

test('Language: texts, dates and numbers change along', (context) => {
    context.after(() => setSpeech(GERMAN));
    const day = dateFormat({ weekday: 'long' });
    const at = new Date('2026-12-24T12:00:00');
    assert.deepEqual([t.settings.settings, day.format(at), decimal(1.5, 1)], ['Einstellungen', 'Donnerstag', '1,5']);
    assert.equal(inEnglish(() => t.settings.settings), 'Settings');
    assert.equal(t.settings.settings, 'Einstellungen');
    setSpeech({ language: 'en', locale: 'en-GB' });
    assert.deepEqual([t.settings.settings, day.format(at), decimal(1.5, 1)], ['Settings', 'Thursday', '1.5']);
});

test('Language: no German text in the English ones', () => {
    const areas = Object.entries(en).flatMap(([area, texts]) => Object.entries(texts).map(([key, text]) => [`${area}.${key}`, String(text)] as const));
    assert.deepEqual(areas.filter(([, text]) => /[äöüßÄÖÜ]|\b(?:und|nicht|der|die|das|ist|wird|mit|kein)\b/.test(text.replaceAll('Vör', ''))).map(([key]) => key), []);
    assert.deepEqual(Object.keys(en), Object.keys(de));
});

test('Language: German is only in the German texts', () => {
    const files = globSync('src/**/*.{ts,tsx,css,html}', { exclude: ['src/texts/de/**'] });
    const allowed = /UMLAUTS|TOMORROW =|URGENT =|“Donnerstag/;
    const found = files.flatMap((file) => readFileSync(file, 'utf8').split('\n').filter((line) => /[äöüßÄÖÜ]/.test(line.replaceAll('Vör', '')) && !allowed.test(line)).map((line) => `${file}: ${line.trim().slice(0, 80)}`));
    assert.deepEqual(found, []);
});
