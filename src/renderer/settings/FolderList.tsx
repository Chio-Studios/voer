import { useState } from 'react';
import { isClaudeMemory } from '../../shared/paths.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Field } from '../ui/Field.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

interface FolderListProps {
    title: string;
    note: string;
    folders: string[];
    onChange: (folders: string[]) => void;
}

/** From this many on they become one line. */
const MANY = 3;

export function FolderList({ title, note, folders, onChange }: FolderListProps) {
    const home = useStore((state) => state.data.home);
    const [isOpen, setOpen] = useState(false);
    const memories = folders.filter(isClaudeMemory);
    const isGrouped = memories.length >= MANY;
    const others = isGrouped ? folders.filter((folder) => !isClaudeMemory(folder)) : folders;
    const add = async () => {
        const folder = await attempt(() => api.request('chooseFolder'));
        if (folder && !folders.includes(folder)) onChange([...folders, folder]);
    };
    const row = (folder: string) => (
        <li key={folder}>
            <code title={folder}>{shortPath(folder, home)}</code>
            <Button icon="trash" onClick={() => onChange(folders.filter((entry) => entry !== folder))}>
                {t.settings.remove}
            </Button>
        </li>
    );
    return (
        <Field title={title} note={note}>
            <ul className="folder-list">
                {others.map(row)}
                {isGrouped && (
                    <li>
                        <Button icon={isOpen ? 'up' : 'down'} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
                            {t.settings.memoryOfClaude(memories.length)}
                        </Button>
                        <ConfirmButton icon="trash" label={t.settings.removeAll} onConfirm={() => onChange(others)} />
                    </li>
                )}
                {isGrouped && isOpen && memories.map(row)}
                <li>
                    <Button icon="plus" onClick={() => void add()}>
                        {t.settings.folder}
                    </Button>
                </li>
            </ul>
        </Field>
    );
}
