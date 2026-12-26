import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Field } from '../ui/Field.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

interface FolderListProps {
    title: string;
    note: string;
    folders: string[];
    onChange: (folders: string[]) => void;
}

export function FolderList({ title, note, folders, onChange }: FolderListProps) {
    const home = useStore((state) => state.data.home);
    const add = async () => {
        const folder = await attempt(() => api.request('chooseFolder'));
        if (folder && !folders.includes(folder)) onChange([...folders, folder]);
    };
    return (
        <Field title={title} note={note}>
            <ul className="folder-list">
                {folders.map((folder) => (
                    <li key={folder}>
                        <code title={folder}>{shortPath(folder, home)}</code>
                        <Button icon="trash" onClick={() => onChange(folders.filter((entry) => entry !== folder))}>
                            {t.settings.remove}
                        </Button>
                    </li>
                ))}
                <li>
                    <Button icon="plus" onClick={() => void add()}>
                        {t.settings.folder}
                    </Button>
                </li>
            </ul>
        </Field>
    );
}
