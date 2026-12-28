import { features } from '../../shared/platform.ts';
import { lastPart } from '../../shared/paths.ts';
import { useState } from 'react';
import { MOST_CONFIG, type WidgetEntry } from '../../shared/widgets.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { BlockEditor } from './BlockEditor.tsx';
import { MacFocusField } from './MacFocusField.tsx';
import { KINDS, type FieldDef } from './kinds.ts';
import { putWidget, removeWidget } from './manage.ts';
import { Button } from '../ui/Button.tsx';
import { SwitchInput } from '../ui/SwitchInput.tsx';
import { Select } from '../ui/Select.tsx';
import { t } from '../../texts/index.ts';

function FormField({ field, value, onChange }: { field: FieldDef; value: unknown; onChange: (value: unknown) => void }) {
    const own = useStore((state) => state.data.settings.stations);
    const { label, note, type, placeholder } = field;
    const hint = note && <small>{note}</small>;
    if (type === 'switch')
        return (
            <label className="form-switch">
                <SwitchInput isOn={value === true} onChange={onChange} />
                {label}
            </label>
        );
    if (type === 'macFocus') return <MacFocusField label={label} isOn={value === true} onChange={onChange} />;
    if (type === 'station')
        return (
            <label>
                {label}
                <Select value={String(value ?? '')} empty={t.widgets.none2} options={own.map(({ url, name }) => ({ value: url, label: name }))} onChange={onChange} />
            </label>
        );
    if (type === 'pictures') {
        const paths = Array.isArray(value) ? value.map(String) : [];
        const choose = async () => {
            const found = await attempt(() => api.request('choosePictures'));
            if (found?.length) onChange([...new Set([...paths, ...found])]);
        };
        return (
            <div className="form-paths">
                {label}
                <small>{paths.length ? count(paths.length, t.widgets.folderOrPictureChosen, t.widgets.foldersOrPicturesChosen) : t.widgets.foldersOrSinglePictures}</small>
                <ul>
                    {paths.map((path) => (
                        <li key={path} title={path}>
                            <span>{lastPart(path)}</span>
                            <Button icon="trash" onClick={() => onChange(paths.filter((entry) => entry !== path))}>
                                {t.widgets.remove}
                            </Button>
                        </li>
                    ))}
                </ul>
                <Button icon="folder" onClick={() => void choose()}>
                    {t.widgets.choose}
                </Button>
            </div>
        );
    }
    return (
        <label>
            {label}
            {hint}
            <input type={type} min={type === 'number' ? 1 : undefined} value={String(value ?? '')} placeholder={placeholder} spellCheck={false} onChange={(event) => onChange(type === 'number' ? Number(event.target.value) || '' : event.target.value)} />
        </label>
    );
}

const isEmpty = (value: unknown) => value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

/** Name and details of a widget, for new as well as existing ones. */
export function WidgetForm({ entry, onDone }: { entry: WidgetEntry; onDone: () => void }) {
    const isKnown = useStore((state) => state.data.settings.widgets.some(({ id }) => id === entry.id));
    const [draft, setDraft] = useState(entry);
    const [secrets, setSecrets] = useState<Record<string, string>>({});
    const kind = KINDS[entry.kind];
    const fields = (kind.fields ?? []).filter(({ type }) => type !== 'macFocus' || features().systemFocus);
    const isReady = fields.every((field) => !field.isNeeded || !isEmpty(draft.config[field.key]));
    const isTooLong = JSON.stringify(draft.config).length > MOST_CONFIG;
    const change = (key: string, value: unknown) => setDraft({ ...draft, config: { ...draft.config, [key]: value } });
    const save = async () => {
        if ((await putWidget({ ...draft, title: draft.title.trim() })) === undefined) return;
        for (const [blockId, secret] of Object.entries(secrets)) if (secret.trim()) await attempt(() => api.request('saveBlockSecret', entry.id, blockId, secret));
        onDone();
    };
    return (
        <form
            className="widget-edit-form"
            onSubmit={(event) => {
                event.preventDefault();
                if (isReady && !isTooLong) void save();
            }}
        >
            <label>
                {t.widgets.name}
                <input autoFocus value={draft.title} placeholder={kind.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </label>
            {fields.map((field) => (
                <FormField key={field.key} field={field} value={draft.config[field.key]} onChange={(value) => change(field.key, value)} />
            ))}
            {entry.kind === 'custom' && <BlockEditor value={draft.config.blocks} secrets={secrets} onChange={(blocks) => change('blocks', blocks)} onSecret={(blockId, secret) => setSecrets({ ...secrets, [blockId]: secret })} />}
            {isTooLong && <p className="text-warning" role="alert">{t.widgets.textTooLong}</p>}
            <footer>
                <Button icon={isKnown ? 'check' : 'plus'} type="submit" variant="primary" disabled={!isReady || isTooLong}>
                    {isKnown ? t.widgets.save : t.widgets.add}
                </Button>
                <Button onClick={onDone}>
                    {t.widgets.cancel}
                </Button>
                {isKnown && (
                    <Button icon="trash" variant="danger" onClick={() => void removeWidget(entry.id).then(onDone)}>
                        {t.widgets.removeWidget}
                    </Button>
                )}
            </footer>
        </form>
    );
}
