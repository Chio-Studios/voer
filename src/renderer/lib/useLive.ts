import { useEffect, useState } from 'react';
import type { DevicesState } from '../../shared/devices.ts';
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

export function useDevices(): DevicesState | undefined {
    const [state, setState] = useState<DevicesState>();
    useEffect(() => {
        void attempt(() => api.request('devicesState')).then(setState);
        return api.on('devices', setState);
    }, []);
    return state;
}
