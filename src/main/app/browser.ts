import { app, shell } from 'electron';
import { openOutside } from '../lib/outside.ts';

export const openInBrowser = (url: string): Promise<void> => openOutside(url, { isHidden: Boolean(process.env.VOER_HIDDEN), folder: app.getPath('userData'), open: (address) => shell.openExternal(address) });
