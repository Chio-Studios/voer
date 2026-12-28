import { waitingThere } from '../../shared/devices.ts';
import type { GitHubPull } from '../../shared/github.ts';
import type { SessionState, Snapshot } from '../../shared/types.ts';
import { count } from './format.ts';
import type { View } from './store.ts';
import { masterTab, needsYou, openTabs } from './tabs.ts';
import { t } from '../../texts/index.ts';

export interface WaitingItem {
    key: string;
    title: string;
    reason: string;
    mark: SessionState;
    view?: View;
    pull?: GitHubPull;
}

/** Approved, and nothing is left to do except merging it. */
export const isReadyToMerge = (pull: GitHubPull) => !pull.wantsReview && pull.isMine && pull.review === 'approved' && pull.checks !== 'failed' && pull.checks !== 'running' && pull.openThreads === 0;

/** Why a PR needs something from you, empty if not. */
export function pullReason(pull: GitHubPull): string {
    if (pull.wantsReview) return t.lib.yourReviewIsRequested;
    if (!pull.isMine) return '';
    const reasons = [pull.checks === 'failed' ? t.lib.checksRed : '', pull.review === 'changes' ? t.lib.changesRequested : '', pull.openThreads > 0 ? count(pull.openThreads, t.lib.openComment, t.lib.openComments) : ''];
    return reasons.filter(Boolean).join(', ') || (isReadyToMerge(pull) ? t.lib.approvedReadyToMerge : '');
}

/** Everything currently waiting for you, sessions before GitHub, those here before those on other devices. */
export function waitingItems(data: Pick<Snapshot, 'sessions' | 'remotes' | 'terminals' | 'github'>): WaitingItem[] {
    const sessions = [masterTab(data) ?? [], openTabs(data)]
        .flat()
        .filter((tab) => needsYou(tab.state))
        .map((tab): WaitingItem => ({ key: tab.key, title: tab.title, reason: tab.state === 'asks' ? t.lib.asks(tab.line) : t.lib.finished2, mark: tab.state, view: tab.view }));
    const remotes = waitingThere(data.remotes).map(({ key, title, state, lastStep, deviceName }): WaitingItem => ({ key, title, reason: `${deviceName}, ${state === 'asks' ? t.lib.asks(lastStep || t.lib.isAskingYouSomething) : t.lib.finished2}`, mark: state, view: { kind: 'remote', id: key } }));
    const pulls = data.github.pulls.flatMap((pull): WaitingItem[] => {
        const reason = pullReason(pull);
        return reason ? [{ key: pull.url, title: `#${pull.number} ${pull.title}`, reason, mark: pull.checks === 'failed' ? 'asks' : 'ready', pull }] : [];
    });
    return [...sessions, ...remotes, ...pulls];
}
