import { useMemo, useState } from 'react';
import { attempt, showView, start } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { notice, setState, useStore, type Handover } from '../lib/store.ts';
import { masterTab, openTabs, STATE_TEXT, type Tab } from '../lib/tabs.ts';
import { Button } from '../ui/Button.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { Select } from '../ui/Select.tsx';
import { byAlphabet } from '../../shared/words.ts';
import { StateSign } from '../ui/StateSign.tsx';
import { t } from '../../texts/index.ts';

const close = () => setState({ handover: null });

/** A prompt goes to an open session or starts a new one. It is never sent by itself. */
export function HandOver({ handover }: { handover: Handover }) {
    const { sessions, terminals, projects, settings } = useStore((state) => state.data);
    const [text, setText] = useState(handover.text);
    const [project, setProject] = useState('');
    const targets = useMemo(() => [masterTab({ sessions, terminals }) ?? [], openTabs({ sessions, terminals })].flat().filter((tab) => tab.terminal?.kind === 'claude' && tab.terminal.sessionId !== handover.from), [sessions, terminals, handover.from]);
    const choices = useMemo(() => projects.filter((entry) => entry.path !== settings.workspace).sort((a, b) => byAlphabet(a.name, b.name)), [projects, settings.workspace]);
    const give = async (tab: Tab) => {
        const id = tab.terminal?.id;
        if (!id) return;
        const isDone = await attempt(() => api.request('handOver', id, text).then(() => true));
        if (!isDone) return;
        close();
        showView(tab.view);
        notice(t.project.nowInTheInput(tab.title));
    };
    const begin = () => {
        close();
        void start('claude', project || undefined, project ? t.project.project3(project, text) : text);
    };
    return (
        <Modal label={t.project.passOnPrompt} onClose={close}>
            <div className="modal handover">
                <ModalHeader title={t.project.passOnPrompt} onClose={close} />
                <textarea aria-label={t.project.prompt} className="scroll" spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
                <ul className="scroll">
                    {targets.length === 0 && <li className="quiet">{t.project.noOtherSessionIsOpen}</li>}
                    {targets.map((tab) => (
                        <li key={tab.key}>
                            <Button className="team-row" disabled={!text.trim() || tab.state === 'asks'} onClick={() => void give(tab)}>
                                <StateSign state={tab.state} />
                                <b>{tab.title}</b>
                                <span>{tab.state === 'asks' ? t.project.isWaitingForYourAnswer : STATE_TEXT[tab.state]}</span>
                            </Button>
                        </li>
                    ))}
                </ul>
                <footer>
                    <Select aria-label={t.project.projectForTheNewSession} value={project} empty={t.project.withoutAProject} options={choices.map(({ path, name, group }) => ({ value: path, label: group ? `${name}, ${group}` : name }))} onChange={setProject} />
                    <Button icon="plus" disabled={!text.trim()} onClick={begin}>
                        {t.project.startNewSession}
                    </Button>
                </footer>
            </div>
        </Modal>
    );
}
