import { useState } from 'react';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { setState, useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { Modal, ModalHeader } from '../ui/Modal.tsx';
import { t } from '../../texts/index.ts';

const close = () => setState({ overlay: null, serverWish: null });
const COLUMNS = 120;
const ROWS = 40;

/** When carrying on: the dev server from last time is no longer running. The app never starts it by itself. */
export function ServerModal() {
    const wish = useStore((state) => state.serverWish);
    const name = useStore((state) => state.data.projects.find((project) => project.path === wish?.project)?.name);
    const [isBusy, setBusy] = useState(false);
    if (!wish) return null;
    const { project, scripts, isKnown } = wish;
    const start = async (wanted: string[]) => {
        setBusy(true);
        for (const script of wanted) {
            const terminal = await attempt(() => api.request('startDev', project, script));
            if (terminal) await attempt(() => api.request('startTerminal', terminal.id, COLUMNS, ROWS));
        }
        close();
    };
    return (
        <Modal label={t.panels.startDevServer2} onClose={close}>
            <div className="modal servers">
                <ModalHeader title={t.panels.startDevServer} onClose={close} />
                <p>{t.panels.serverRanIn(name ?? '')} {isKnown ? t.panels.theCommandWas : t.panels.whichCommandShouldItBe}</p>
                <footer>
                    {scripts.map((script, index) => (
                        <Button key={script} autoFocus={index === 0} variant={isKnown && index === 0 ? 'primary' : undefined} disabled={isBusy} onClick={() => void start([script])}>
                            {script}
                        </Button>
                    ))}
                    {isKnown && scripts.length > 1 && (
                        <Button icon="play" disabled={isBusy} onClick={() => void start(scripts)}>
                            {t.panels.all}
                        </Button>
                    )}
                    <Button disabled={isBusy} onClick={close}>
                        {t.panels.carryOnWithoutAServer}
                    </Button>
                </footer>
            </div>
        </Modal>
    );
}
