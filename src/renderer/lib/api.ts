import type { Bridge } from '../../shared/api.ts';

declare global {
    interface Window {
        workspace: Bridge;
    }
}

export const api = window.workspace;

/** Error text from the main process without Electron's preamble. */
export function errorText(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
