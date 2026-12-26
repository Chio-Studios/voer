import type { LanguageChoice } from '../../shared/speech.ts';
import { t } from '../../texts/index.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Choice } from '../ui/Choice.tsx';
import { Field } from '../ui/Field.tsx';

export function LanguageField() {
    const language = useStore((state) => state.data.settings.language);
    const choices: [LanguageChoice, string][] = [
        ['auto', t.settings.automatic2],
        ['de', 'Deutsch'],
        ['en', 'English'],
    ];
    return (
        <Field title={t.settings.language} note={t.settings.languageNote}>
            <Choice label={t.settings.language} value={language} options={choices} onChange={(next) => void attempt(() => api.request('saveSettings', { language: next }))} />
        </Field>
    );
}
