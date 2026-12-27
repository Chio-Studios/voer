import { system } from '../../shared/platform.ts';
import { mac } from './mac/index.ts';
import type { Platform } from './platform.ts';
import { windows } from './windows/index.ts';

export const platform: Platform = system() === 'windows' ? windows : mac;
