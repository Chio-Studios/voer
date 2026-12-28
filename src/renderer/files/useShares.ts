import { useEffect, useState } from 'react';
import type { SharesState } from '../../shared/shares.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';

/** Shared folders, what waits and the history, always as they are now. */
export function useShares(): SharesState | undefined {
    const [state, setState] = useState<SharesState>();
    useEffect(() => {
        let isCurrent = true;
        let [isLoading, isWanted] = [false, false];
        // Every state compares all waiting files, so there is never more than one on its way.
        const load = async () => {
            if (isLoading) return void (isWanted = true);
            isLoading = true;
            const next = await attempt(() => api.request('sharesState'));
            isLoading = false;
            if (isCurrent && next) setState(next);
            if (!isCurrent || !isWanted) return;
            isWanted = false;
            void load();
        };
        void load();
        const stop = api.on('shares', () => void load());
        return () => {
            isCurrent = false;
            stop();
        };
    }, []);
    return state;
}
