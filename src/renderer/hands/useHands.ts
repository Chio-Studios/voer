import { useSyncExternalStore } from 'react';
import { handControl, type HandState } from './HandControl.ts';

export const useHands = (): HandState => useSyncExternalStore(handControl.subscribe, () => handControl.state);
