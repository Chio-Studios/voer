import { Loading } from '../lib/Loading.tsx';
import { setState, useStore } from '../lib/store.ts';
import { Widget } from '../widgets/Widget.tsx';
import { levelsOf } from './levels.ts';
import { SystemPanel } from './SystemPanel.tsx';
import { Button } from '../ui/Button.tsx';
import { t } from '../../texts/index.ts';

export function SystemWidget() {
    const system = useStore((state) => state.data.system);
    if (!system) {
        return (
            <Widget title={t.overview.system} isLoading>
                <Loading />
            </Widget>
        );
    }
    return (
        <Widget
            title={t.overview.system}
            fact={`RAM ${levelsOf(system).memory.share} %`}
            tools={
                <Button icon="trash" onClick={() => setState({ overlay: 'cleanup' })}>
                    {t.overview.freeUpSpace}
                </Button>
            }
        >
            <SystemPanel system={system} />
        </Widget>
    );
}
