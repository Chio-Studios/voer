import type { ClaudeStatus, Limit, PromptCache } from '../../shared/types.ts';
import { shortTimeLeft } from '../lib/format.ts';
import { t } from '../../texts/index.ts';

export const level = (used: number) => (Math.round(used) >= 80 ? 'high' : Math.round(used) >= 60 ? 'middle' : 'low');

/** An expired limit has long been free again, the old number would be wrong. */
export const current = (limit: Limit | undefined, now: number) => (limit && !(limit.resetsAt > 0 && limit.resetsAt <= now) ? limit : undefined);

export const cacheLeft = (cache: PromptCache, now: number) => (cache.isWarm && cache.expiresAt > now ? shortTimeLeft(cache.expiresAt - now) : t.panels.expired);

export const modelNote = ({ effort, cache }: ClaudeStatus, now: number) => [effort, cache && t.panels.cache(cacheLeft(cache, now))].filter(Boolean).join(', ');

export const changedLines = ({ added, removed }: ClaudeStatus) => (added + removed > 0 ? `+${added} −${removed}` : '');
