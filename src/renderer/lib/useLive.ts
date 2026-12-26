import { useEffect, useState } from 'react';
import type { UpdateState } from '../../shared/desk.ts';
import { attempt } from './actions.ts';
import { api } from './api.ts';

export function useUpdate(): UpdateState | undefined {
    const [state, setState] = useState<UpdateState>();
    useEffect(() => {
        void attempt(() => api.request('updateState')).then(setState);
        return api.on('update', setState);
    }, []);
    return state;
}
