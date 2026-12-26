import { useState, type FunctionComponent } from 'react';
import { setState } from '../lib/store.ts';
import { LAST_SECTION } from './open.ts';
import { SECTIONS } from './sections.tsx';
import { Button, CloseButton } from '../ui/Button.tsx';
import { Modal } from '../ui/Modal.tsx';
import { t } from '../../texts/index.ts';

const close = () => setState({ overlay: null });

/** All settings in one place, ⌘, opens them from anywhere. Every change applies at once. */
export function SettingsModal() {
    const [chosen, setChosen] = useState(() => localStorage.getItem(LAST_SECTION) ?? '');
    const section = SECTIONS.find((entry) => entry.id === chosen) ?? SECTIONS[0];
    if (!section) return null;
    const Content: FunctionComponent = section.content;
    return (
        <Modal label={t.settings.settings} onClose={close}>
            <div className="settings">
                <nav aria-label={t.settings.sections}>
                    <h2>{t.settings.settings}</h2>
                    {SECTIONS.map(({ id, name }) => (
                        <Button
                            key={id}
                            autoFocus={id === section.id}
                            aria-current={id === section.id || undefined}
                            onClick={() => {
                                localStorage.setItem(LAST_SECTION, id);
                                setChosen(id);
                            }}
                        >
                            {name}
                        </Button>
                    ))}
                </nav>
                <div className="settings-content">
                    <header>
                        <h3>{section.name}</h3>
                        <CloseButton className="panel-icon" onClick={close} />
                    </header>
                    <div key={section.id} className="settings-page scroll">
                        <Content />
                    </div>
                </div>
            </div>
        </Modal>
    );
}
