import { attempt, showMaster } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { isBlank } from './graph.ts';
import { t } from '../../texts/index.ts';

/** What to do first when there is no project yet. */
export function EmptyMap() {
    const data = useStore((state) => state.data);
    if (!isBlank(data)) return null;
    const { settings } = data;
    const addFolder = async () => {
        const folder = await attempt(() => api.request('chooseFolder'));
        if (folder) await attempt(() => api.request('saveSettings', { projectRoots: [...new Set([...settings.projectRoots, folder])] }));
    };
    const askMaster = async () => {
        const master = await attempt(() => api.request('openMaster'));
        if (!master) return;
        showMaster();
        await attempt(() => api.request('handOver', master.id, t.map.createAProjectFor));
    };
    return (
        <section className="empty-map" onPointerDown={(event) => event.stopPropagation()}>
            <h2>{t.map.noProjectsYet}</h2>
            <p>{t.map.everyGitRepoAppears}</p>
            <div className="chips">
                <Button icon="folder" variant="primary" onClick={() => void addFolder()}>
                    {t.map.addProjectFolder}
                </Button>
                <Button icon="chat" onClick={() => void askMaster()}>
                    {t.map.letTheMasterCreateOne}
                </Button>
            </div>
        </section>
    );
}
