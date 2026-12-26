import { useEffect, useState } from 'react';
import { PRODUCT } from '../../shared/product.ts';
import type { SetupCheck } from '../../shared/setup.ts';
import type { Settings } from '../../shared/types.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { shortPath } from '../lib/format.ts';
import { Loading } from '../lib/Loading.tsx';
import { notice, useStore } from '../lib/store.ts';
import { Field, TextField } from '../ui/Field.tsx';
import { FolderList } from './FolderList.tsx';
import { Button } from '../ui/Button.tsx';
import { Select } from '../ui/Select.tsx';
import { t } from '../../texts/index.ts';

const save = (patch: Partial<Settings>) => void attempt(() => api.request('saveSettings', patch));
const copy = (command: string) => void navigator.clipboard.writeText(command).then(() => notice(t.settings.commandCopiedPasteItInto));

function CheckRow({ check }: { check: SetupCheck }) {
    const { title, state, isNeeded, note, command } = check;
    return (
        <li data-state={state} data-needed={isNeeded || undefined}>
            <i className="dot" />
            <b>{title}</b>
            <span>{note}</span>
            {command && (
                <Button icon="copy" title={command} onClick={() => copy(command)}>
                    {t.settings.copyCommand}
                </Button>
            )}
        </li>
    );
}

export function Checks({ title }: { title?: string }) {
    const [checks, setChecks] = useState<SetupCheck[]>();
    const [round, setRound] = useState(0);
    useEffect(() => {
        let isCurrent = true;
        setChecks(undefined);
        void attempt(() => api.request('checkSetup')).then((found) => isCurrent && setChecks(found ?? []));
        return () => {
            isCurrent = false;
        };
    }, [round]);
    return (
        <section className="setup-checks">
            <header>
                <h4>{title}</h4>
                <Button icon="reload" disabled={!checks} onClick={() => setRound(round + 1)}>
                    {t.settings.checkAgain}
                </Button>
            </header>
            {checks ? (
                <ul>
                    {checks.map((check) => (
                        <CheckRow key={check.id} check={check} />
                    ))}
                </ul>
            ) : (
                <Loading rows={5} />
            )}
        </section>
    );
}

export function FolderFields() {
    const settings = useStore((state) => state.data.settings);
    const home = useStore((state) => state.data.home);
    const chooseWorkspace = async () => {
        const folder = await attempt(() => api.request('chooseFolder'));
        if (folder) save({ workspace: folder });
    };
    return (
        <>
            {settings.workspace === home && (
                <Field title={t.settings.noFolderYet} note={t.settings.voerCanCreate(PRODUCT)}>
                    <Button icon="plus" variant="primary" onClick={() => void attempt(() => api.request('makeFolders'))}>
                        {t.settings.createFolders}
                    </Button>
                </Field>
            )}
            <Field title={t.settings.startFolder} note={t.settings.theMasterStartsHereSessions}>
                <code title={settings.workspace}>{shortPath(settings.workspace, home)}</code>
                <Button icon="folder" onClick={() => void chooseWorkspace()}>
                    {t.settings.change}
                </Button>
            </Field>
            <FolderList title={t.settings.projects} note={t.settings.allGitReposBelowAppear} folders={settings.projectRoots} onChange={(projectRoots) => save({ projectRoots })} />
            <FolderList title={t.settings.knowledge} note={t.settings.foldersWithMarkdownNotes} folders={settings.knowledgeRoots} onChange={(knowledgeRoots) => save({ knowledgeRoots })} />
            <TextField title={t.settings.hiddenNoteFolders} note={t.settings.namesSeparatedByCommas} value={settings.hiddenFolders.join(', ')} onSave={(text) => save({ hiddenFolders: text.split(',').map((name) => name.trim()).filter(Boolean) })} />
        </>
    );
}

export function PersonFields() {
    const settings = useStore((state) => state.data.settings);
    const editors = useStore((state) => state.data.editors);
    return (
        <>
            <TextField title={t.settings.yourFirstName} note={t.settings.thisIsWhatTheMaster} value={settings.ownerName} onSave={(ownerName) => save({ ownerName: ownerName.trim() })} />
            <Field title={t.settings.editor} note={t.settings.opensFilesProjectsAndNotes}>
                <Select
                    aria-label={t.settings.editor}
                    value={editors.some(({ id }) => id === settings.editor) ? settings.editor : ''}
                    empty={t.settings.automatic(editors[0] ? ` (${editors[0].name})` : '')}
                    options={editors.map(({ id, name }) => ({ value: id, label: name }))}
                    onChange={(editor) => save({ editor })}
                />
            </Field>
        </>
    );
}

export function Setup() {
    return (
        <>
            <FolderFields />
            <PersonFields />
            <Checks title={t.settings.programs} />
        </>
    );
}
