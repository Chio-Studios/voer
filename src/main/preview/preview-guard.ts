import { system } from '../../shared/platform.ts';
import { session, type BrowserWindow, type Session } from 'electron';
import { openInBrowser } from '../app/browser.ts';
import { isWeb } from '../lib/outside.ts';
import { isPreviewArea } from '../../shared/preview-area.ts';
import { isPressedByClaude, trackPreview } from './preview-page.ts';

const APP_KEYS = /^[0-9degjklnoptw,+=-]$/;
/** Without a check of its own Electron grants these silently, for example notifications in the name of the app. */
const SENSITIVE = new Set(['notifications', 'media', 'geolocation', 'clipboard-read', 'idle-detection', 'midi', 'midiSysex', 'hid', 'serial', 'usb', 'openExternal', 'display-capture']);

const previews = new Set<Session>();

/** Every area is a session of its own in Electron and starts without any rules. */
function protectedPreview(area: string): void {
    const preview = session.fromPartition(area);
    if (previews.has(preview)) return;
    previews.add(preview);
    preview.setPermissionRequestHandler((_contents, permission, done) => done(permission === 'clipboard-sanitized-write' || permission === 'fullscreen'));
    preview.setPermissionCheckHandler((_contents, permission) => !SENSITIVE.has(permission));
}

/** Foreign pages only run in the preview: without Node, without access to the app, without camera and location. */
export function guard(window: BrowserWindow, appUrl: string): void {
    window.webContents.on('will-attach-webview', (event, preferences, params) => {
        delete preferences.preload;
        preferences.nodeIntegration = false;
        preferences.contextIsolation = true;
        preferences.sandbox = true;
        const area = params.partition ?? '';
        if (isPreviewArea(area) && (isWeb(params.src ?? '') || params.src === 'about:blank')) protectedPreview(area);
        else event.preventDefault();
    });
    window.webContents.on('did-attach-webview', (_event, contents) => {
        trackPreview(contents);
        contents.setWindowOpenHandler(({ url }) => {
            if (isWeb(url)) void contents.loadURL(url);
            return { action: 'deny' };
        });
        // Esc only belongs to the page once someone has clicked into it.
        let isInUse = false;
        contents.on('input-event', (_event, input) => {
            if (input.type === 'mouseDown') isInUse = true;
        });
        contents.on('before-input-event', (event, input) => {
            if (isPressedByClaude(contents.id)) return;
            const isMain = system() === 'windows' ? input.control && !input.meta : input.meta && !input.control;
            const isShortcut = isMain && !input.shift && !input.alt && APP_KEYS.test(input.key);
            if (input.type !== 'keyDown' || !(isShortcut || (input.key === 'Escape' && !isInUse))) return;
            event.preventDefault();
            window.webContents.focus();
            window.webContents.send('shortcut', input.key);
        });
        contents.on('will-navigate', (event, url) => {
            if (!isWeb(url)) event.preventDefault();
        });
    });

    window.webContents.setWindowOpenHandler(({ url }) => {
        void openInBrowser(url);
        return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event, url) => {
        if (!url.startsWith(appUrl)) event.preventDefault();
    });
}
