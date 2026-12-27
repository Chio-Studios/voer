import { separatorOf } from '../../shared/paths.ts';
import { useState } from 'react';
import type { ProjectDisk } from '../../shared/project.ts';
import type { Project } from '../../shared/types.ts';
import { showView } from '../lib/actions.ts';
import { count } from '../lib/format.ts';
import { useStore } from '../lib/store.ts';
import { Island } from '../panels/Island.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const FEW_NOTES = 8;
const SHORTEST_NAME = 4;

interface Doc {
    id: string;
    title: string;
    /** What it is about, one line. */
    about?: string;
    hint: string;
    open: () => void;
}

function DocList({ title, docs }: { title: string; docs: Doc[] }) {
    if (docs.length === 0) return null;
    return (
        <>
            <h3>{title}</h3>
            <ul className="doc-list">
                {docs.map(({ id, title: name, about, hint, open }) => (
                    <li key={id}>
                        <Button title={hint} onClick={open}>
                            <b>{name}</b>
                            {about && <small>{about}</small>}
                        </Button>
                    </li>
                ))}
            </ul>
        </>
    );
}

export function DocsIsland({ project, docs }: { project: Project; docs: ProjectDisk['docs'] }) {
    const notes = useStore((state) => state.data.notes);
    const [isAll, setAll] = useState(false);
    const name = project.name.toLowerCase();
    const own = name.length < SHORTEST_NAME ? [] : notes.filter((note) => note.id.toLowerCase().includes(`${separatorOf(note.id)}${name}`));
    if (docs.length + own.length === 0) return null;

    const files = docs.map(({ name: file, path }): Doc => ({ id: path, title: file, hint: path, open: () => showView({ kind: 'doc', id: path }) }));
    const known = own.map(({ id, title, excerpt, path }): Doc => ({ id, title, about: excerpt, hint: path, open: () => showView({ kind: 'note', id }) }));

    return (
        <Island title={t.project.documents} fact={[docs.length > 0 && count(docs.length, t.project.file, t.project.files), own.length > 0 && count(own.length, t.project.note, t.project.notes)].filter(Boolean).join(', ')}>
            <DocList title={t.project.inTheProject} docs={files} />
            <DocList title={t.project.fromYourKnowledge} docs={isAll ? known : known.slice(0, FEW_NOTES)} />
            {known.length > FEW_NOTES && (
                <Button variant="link" onClick={() => setAll(!isAll)}>
                    {isAll ? t.project.showFewer : t.project.showAllNotes(known.length)}
                </Button>
            )}
        </Island>
    );
}
