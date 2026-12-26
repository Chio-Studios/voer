import { useEffect, useMemo, useState } from 'react';
import type { Note } from '../../shared/types.ts';
import { attempt, showView } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useEditorName } from '../lib/editor.ts';
import { shortPath } from '../lib/format.ts';
import { Markdown } from '../lib/markdown.tsx';
import { notice, useStore } from '../lib/store.ts';
import { BackButton } from '../panels/BackButton.tsx';
import { Empty, Panel } from '../panels/Panel.tsx';
import { ViewTools } from '../panels/ViewTools.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

const stemOf = (target: string) => (target.split('#')[0]?.split('/').at(-1) ?? '').replace(/\.md$/, '').toLowerCase();

function Related({ title, notes }: { title: string; notes: Note[] }) {
    if (notes.length === 0) return null;
    return (
        <>
            <h3>{title}</h3>
            <ul className="rows">
                {notes.map((note) => (
                    <li key={note.id}>
                        <Button onClick={() => showView({ kind: 'note', id: note.id })}>
                            <span>{note.title}</span>
                            <small>{note.folder}</small>
                        </Button>
                    </li>
                ))}
            </ul>
        </>
    );
}

export function NoteView({ id, isBeside = false }: { id: string; isBeside?: boolean }) {
    const editor = useEditorName();
    const notes = useStore((state) => state.data.notes);
    const home = useStore((state) => state.data.home);
    const [content, setContent] = useState('');
    const note = notes.find((entry) => entry.id === id);
    const related = useMemo(() => ({ to: notes.filter((entry) => note?.links.includes(entry.id)), from: notes.filter((entry) => entry.links.includes(id)) }), [notes, note, id]);
    useEffect(() => {
        setContent('');
        void attempt(() => api.request('note', id)).then((text) => setContent(text ?? ''));
    }, [id]);
    if (!note) return null;
    const follow = (target: string) => {
        if (/^https?:/.test(target)) return void api.request('openExternal', target);
        const found = notes.find((entry) => stemOf(entry.path) === stemOf(target));
        if (found) showView({ kind: 'note', id: found.id });
        else notice(t.panels.noNoteAbout(target));
    };
    return (
        <div className="view note-view">
            <Panel
                title={note.folder}
                heading={
                    <>
                        <BackButton isBeside={isBeside} />
                        <h2>{note.folder}</h2>
                    </>
                }
                fact={shortPath(note.path, home)}
                tools={
                    <>
                        <Button icon="edit" onClick={() => void attempt(() => api.request('openInEditor', note.path))}>
                            {editor}
                        </Button>
                        <ViewTools isBeside={isBeside} />
                    </>
                }
            >
                <div className="scroll reading">
                    <Markdown source={content} onLink={follow} />
                </div>
            </Panel>
            <Panel title={t.panels.linked}>
                <div className="sheet scroll">
                    {related.to.length + related.from.length === 0 && <Empty>{t.panels.notLinkedToAnyOther}</Empty>}
                    <Related title={t.panels.linksTo} notes={related.to} />
                    <Related title={t.panels.mentionedIn} notes={related.from} />
                </div>
            </Panel>
        </div>
    );
}
