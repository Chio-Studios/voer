import { keys } from '../lib/keys.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PadFile } from '../../shared/types.ts';
import { attempt, closePads, start } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { padSide } from '../lib/drawers.ts';
import { useEditorName } from '../lib/editor.ts';
import { when } from '../lib/format.ts';
import { Markdown } from '../lib/markdown.tsx';
import { notice, useStore } from '../lib/store.ts';
import { focusTerminal } from '../lib/terminal-registry.ts';
import { useOptions } from '../map/options.ts';
import { useWorkspace } from '../workspace/useWorkspace.ts';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Choice } from '../ui/Choice.tsx';
import { byAlphabet } from '../../shared/words.ts';
import { t } from '../../texts/index.ts';

const GENERAL = 'general';
const SAVE_AFTER = 400;
const LOOK_AGAIN = 2500;
const slug = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || GENERAL;

/** Text of a file that others may change too: what comes from outside appears here as long as nobody is typing. */
function usePad(name: string) {
    const [text, setText] = useState('');
    const pad = useRef({ name, basis: '', text: '', isChanged: false });
    const save = async () => {
        const { current } = pad;
        if (!current.isChanged) return;
        current.isChanged = false;
        const { name: file, text: written, basis } = current;
        const saved = await attempt(() => api.request('savePad', file, written, basis));
        if (saved === undefined) return void (current.isChanged = true);
        current.basis = saved;
        if (saved !== written && pad.current === current && !current.isChanged) {
            current.text = saved;
            setText(saved);
            notice(t.overview.theNotepadWasAlsoChanged);
        }
    };
    useEffect(() => {
        const current = { name, basis: '', text: '', isChanged: false };
        pad.current = current;
        setText('');
        const load = async () => {
            if (current.isChanged) return;
            const stored = await api.request('readPad', name).catch(() => undefined);
            if (stored === undefined || pad.current !== current || current.isChanged || stored === current.text) return;
            current.basis = current.text = stored;
            setText(stored);
        };
        void load();
        const timer = setInterval(() => void load(), LOOK_AGAIN);
        return () => {
            clearInterval(timer);
            void save();
        };
    }, [name]);
    useEffect(() => {
        const timer = setTimeout(() => void save(), SAVE_AFTER);
        return () => clearTimeout(timer);
    }, [text]);
    const write = (next: string) => {
        Object.assign(pad.current, { text: next, isChanged: true });
        setText(next);
    };
    return { text, write };
}

/** Notepads as Markdown files, one per project. From anywhere with ⌘E. */
export function PadDrawer() {
    const view = useStore((state) => state.view);
    const projects = useStore((state) => state.data.projects);
    const { terminal, repos, send } = useWorkspace(view);
    const workspace = useStore((state) => state.data.settings.workspace);
    const near = projects.find((project) => project.path === repos.find((repo) => repo !== workspace));
    const [name, setName] = useState(() => (near ? slug(near.name) : GENERAL));
    const [files, setFiles] = useState<PadFile[]>([]);
    const [isReading, setReading] = useState(false);
    const { text, write } = usePad(name);
    const isEmpty = !text.trim();
    const { masterSide } = useOptions();
    const isMasterOpen = useStore((state) => state.isMasterOpen);
    const isGitHubOpen = useStore((state) => state.isGitHubOpen);
    const editor = useEditorName();
    useEffect(() => {
        const load = () => void api.request('pads').then(setFiles);
        load();
        const timer = setInterval(load, LOOK_AGAIN);
        return () => clearInterval(timer);
    }, []);
    const names = useMemo(() => new Map(projects.filter((project) => !project.worktreeOf).map((project) => [slug(project.name), project])), [projects]);
    const filled = [...new Set([GENERAL, name, ...files.map((file) => file.name)])];
    const others = [...names.keys()].filter((entry) => !filled.includes(entry)).sort((a, b) => byAlphabet(a, b));
    const labelOf = (entry: string) => (entry === GENERAL ? t.overview.general : (names.get(entry)?.name ?? entry));
    const file = files.find((entry) => entry.name === name);

    const give = async () => {
        const project = names.get(name)?.path;
        if (send.onInsert && terminal) {
            if (await send.onInsert(text.trim())) focusTerminal(terminal.id);
        } else await start('claude', project, project ? t.overview.project2(project, text.trim()) : text.trim());
    };
    return (
        <aside className="pads" data-side={padSide({ masterSide, isMasterOpen, isGitHubOpen })} aria-label={t.overview.notepads2}>
            <header>
                <h2>{t.overview.notepads}</h2>
                <select aria-label={t.overview.whichNotepad} value={name} onChange={(event) => setName(event.target.value)}>
                    <optgroup label={t.overview.existing}>
                        {filled.map((entry) => (
                            <option key={entry} value={entry}>
                                {labelOf(entry)}
                            </option>
                        ))}
                    </optgroup>
                    <optgroup label={t.overview.newForAProject}>
                        {others.map((entry) => (
                            <option key={entry} value={entry}>
                                {labelOf(entry)}
                            </option>
                        ))}
                    </optgroup>
                </select>
                <span className="gap" />
                <Choice
                    value={isReading ? 'read' : 'write'}
                    options={[
                        ['write', t.overview.write],
                        ['read', t.overview.read],
                    ]}
                    onChange={(mode) => setReading(mode === 'read')}
                />
                <CloseButton className="panel-icon" aria-label={t.overview.closeNotepads} title={keys('⌘E')} onClick={closePads} />
            </header>
            {isReading ? (
                <div className="pad-reading scroll">{isEmpty ? <p className="quiet">{t.overview.theNotepadIsEmpty}</p> : <Markdown source={text} onLink={(target) => void api.request('openExternal', target)} />}</div>
            ) : (
                <textarea autoFocus className="scroll" aria-label={t.overview.textOfTheNotepad} placeholder={t.overview.padExample} spellCheck={false} value={text} onChange={(event) => write(event.target.value)} />
            )}
            <footer>
                <Button icon={send.onInsert ? 'send' : 'plus'} variant="primary" disabled={isEmpty} onClick={() => void give()}>
                    {send.onInsert ? t.overview.intoClaudesInput : t.overview.newSessionWithIt}
                </Button>
                {file && (
                    <Button icon="edit" title={file.path} onClick={() => void attempt(() => api.request('openInEditor', file.path))}>
                        {editor}
                    </Button>
                )}
                <small>{file && t.overview.changed2(when(file.updatedAt))}</small>
            </footer>
        </aside>
    );
}
