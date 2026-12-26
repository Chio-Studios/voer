import { useEffect, useState } from 'react';
import type { PromptTemplate, Skill } from '../../shared/types.ts';
import { start } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { sortPrompts, useSort, type Prompt } from './sorting.ts';
import { rememberPrompt, usedPrompts } from './used-prompts.ts';
import { Quiet, SortBar, Widget } from './Widget.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const EMPTY: PromptTemplate = { id: '', title: '', text: '' };
const sorts = (): ['name' | 'used', string][] => [
    ['name', t.widgets.byName],
    ['used', t.widgets.lastUsed],
];

function TemplateForm({ template, onDone }: { template: PromptTemplate; onDone: () => void }) {
    const templates = useStore((state) => state.data.settings.templates);
    const [draft, setDraft] = useState(template);
    const others = templates.filter((entry) => entry.id !== template.id);
    const save = (next: PromptTemplate[]) => {
        void api.request('saveSettings', { templates: next });
        onDone();
    };
    return (
        <form
            className="widget-form"
            onSubmit={(event) => {
                event.preventDefault();
                save([...others, { id: template.id || crypto.randomUUID(), title: draft.title.trim(), text: draft.text }]);
            }}
        >
            <input autoFocus aria-label={t.widgets.nameOfTheTemplate} placeholder={t.widgets.name} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            <textarea aria-label={t.widgets.textOfTheTemplate} placeholder={t.widgets.textForClaude} rows={8} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
            <div className="chips">
                <Button icon="check" type="submit" variant="primary" disabled={!draft.title.trim() || !draft.text.trim()}>
                    {t.widgets.save}
                </Button>
                <Button onClick={onDone}>
                    {t.widgets.cancel}
                </Button>
                {template.id && (
                    <Button icon="trash" onClick={() => save(others)}>
                        {t.widgets.delete}
                    </Button>
                )}
            </div>
        </form>
    );
}

function PromptRow({ title, note, onPick, onEdit }: { title: string; note: string; onPick: () => void; onEdit?: () => void }) {
    return (
        <li className="prompt-row">
            <Button title={note} onClick={onPick}>
                <b>{title}</b>
                <span>{note}</span>
            </Button>
            {onEdit && (
                <Button icon="edit" variant="more" onClick={onEdit}>
                    {t.widgets.edit}
                </Button>
            )}
        </li>
    );
}

/** The person's own templates and the skills of Claude Code. */
export function PromptList({ onPick }: { onPick: (text: string) => void }) {
    const templates = useStore((state) => state.data.settings.templates);
    const [skills, setSkills] = useState<Skill[]>([]);
    const [editing, setEditing] = useState<PromptTemplate>();
    const [query, setQuery] = useState('');
    const [sort, setSort] = useSort('prompts', sorts());
    useEffect(() => {
        void api.request('skills').then(setSkills);
    }, []);
    if (editing) return <TemplateForm key={editing.id} template={editing} onDone={() => setEditing(undefined)} />;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (text: string) => words.every((word) => text.toLowerCase().includes(word));
    const own = templates.map((template): Prompt => ({ key: template.id, title: template.title, note: template.text, text: template.text, template }));
    const fromSkills = skills.map((skill): Prompt => ({ key: `/${skill.name}`, title: `/${skill.name}`, note: skill.description, text: `/${skill.name} ` }));
    const found = sortPrompts(own, fromSkills, sort, usedPrompts()).filter((entry) => fits(`${entry.title} ${entry.note}`));
    const pick = ({ key, text }: Prompt) => {
        rememberPrompt(key);
        onPick(text);
    };
    return (
        <div className="prompts">
            <div className="prompts-bar">
                <input type="search" aria-label={t.widgets.filterTemplates} placeholder={t.widgets.filter} value={query} onChange={(event) => setQuery(event.target.value)} />
                <Button icon="plus" onClick={() => setEditing(EMPTY)}>
                    {t.widgets.template}
                </Button>
            </div>
            <SortBar value={sort} options={sorts()} onChange={setSort} />
            <ul>
                {found.map((entry) => (
                    <PromptRow key={entry.key} title={entry.title} note={entry.note} onPick={() => pick(entry)} {...(entry.template ? { onEdit: () => setEditing(entry.template) } : {})} />
                ))}
            </ul>
            {found.length === 0 && <Quiet>{t.widgets.nothingFound}</Quiet>}
        </div>
    );
}

export function Prompts() {
    return (
        <Widget title={t.widgets.templates} tools={<em>{t.widgets.startANewSession}</em>}>
            <PromptList onPick={(text) => void start('claude', undefined, text)} />
        </Widget>
    );
}
