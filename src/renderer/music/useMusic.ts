import { useSyncExternalStore } from 'react';
import { music, type MusicState } from './MusicPlayer.ts';

export const useMusic = (): MusicState => useSyncExternalStore(music.subscribe, () => music.state);
