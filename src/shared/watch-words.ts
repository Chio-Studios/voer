import { t } from '../texts/index.ts';
import type { Watch } from './watches.ts';

const shortRepo = (repo: string) => repo.split('/')[1] ?? repo;

export function watchTitle({ kind, title, target }: Watch): string {
    if (!target) return title || (kind === 'wakeup' ? t.lib.scheduledWakeup : t.lib.backgroundCommand);
    if (kind === 'pull') return t.lib.checksOnPr(target.id, shortRepo(target.repo));
    return kind === 'build' ? t.lib.buildOf(title, shortRepo(target.repo)) : t.lib.deployOf(title, shortRepo(target.repo));
}

/** How it ended, in one word. */
export function watchResult({ kind, state, target }: Watch): string {
    if (state === 'cancelled') return target ? t.lib.noResult : t.lib.cancelled;
    if (kind === 'wakeup') return t.lib.wokenUp;
    if (state === 'failed') return target ? t.lib.red : t.lib.failed;
    return target ? t.lib.green : t.lib.finished;
}
