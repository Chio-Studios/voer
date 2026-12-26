import { targetKey, type WatchTarget } from '../../shared/watches.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';
import { useStore } from '../lib/store.ts';
import { IconButton } from '../ui/IconButton.tsx';
import { t } from '../../texts/index.ts';

/** The eye on a build, deploy or PR, as long as something is running there. */
export function WatchButton({ target, isRunning }: { target: WatchTarget; isRunning: boolean }) {
    const key = targetKey(target);
    const isWatched = useStore((state) => state.data.watches.some((watch) => watch.id === key && watch.state === 'running'));
    if (!isRunning && !isWatched) return null;
    return <IconButton icon="preview" label={isWatched ? t.watches.stopWatching : t.watches.watch} aria-pressed={isWatched} onClick={() => void attempt(() => (isWatched ? api.request('endWatch', key) : api.request('watch', target)))} />;
}
