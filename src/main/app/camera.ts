import { app, session, systemPreferences } from 'electron';
import { system } from '../../shared/platform.ts';
import type { Windows } from './windows.ts';

/** Only after hand control is turned on, before that not even our own interface gets a picture. */
export class Camera {
    private isAllowed = false;

    async allow(): Promise<boolean> {
        // A simulated camera for testing needs no permission from macOS, and Windows only knows its own switch for all programs.
        this.isAllowed = app.commandLine.hasSwitch('use-fake-device-for-media-stream') || system() === 'windows' || (await systemPreferences.askForMediaAccess('camera'));
        return this.isAllowed;
    }

    /** Only our own interface, only video and only after turning it on; no sound, no location. */
    guard(windows: Windows): void {
        session.defaultSession.setPermissionRequestHandler((contents, permission, done, details) => {
            const kinds = 'mediaTypes' in details ? (details.mediaTypes ?? []) : [];
            done(windows.owns(contents) && (permission === 'clipboard-sanitized-write' || (permission === 'media' && this.isAllowed && kinds.length === 1 && kinds[0] === 'video')));
        });
        session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => windows.owns(contents) && (permission === 'clipboard-sanitized-write' || (permission === 'media' && this.isAllowed && details.mediaType !== 'audio')));
    }
}
