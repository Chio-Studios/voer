import { useEffect, useState } from 'react';
import type { SharesState } from '../../shared/shares.ts';
import { attempt } from '../lib/actions.ts';
import { api } from '../lib/api.ts';

/** Shared folders, what waits and the history, always as they are now. */
export function useShares(): SharesState | undefined {
    const [state, setState] = useState<SharesState>();
    useEffect(() => {
        let isCurrent = true;
        const load = () => void attempt(() => api.request('sharesState')).then((next) => isCurrent && next && setState(next));
        load();
        const stop = api.on('shares', load);
        return () => {
            isCurrent = false;
            stop();
        };
    }, []);
    return state;
}
