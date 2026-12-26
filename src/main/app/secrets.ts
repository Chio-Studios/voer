import { safeStorage } from 'electron';
import { join } from 'node:path';
import { readJson, writeJson } from '../lib/json-file.ts';
import { isFields } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

/**
 * Keys for widgets, encrypted with the macOS keychain. The interface never gets them back.
 * If macOS asks for the keychain, only that one call waits. The calls without `Async` would block the whole app,
 * including the MCP server, and all sessions would lose their connection.
 */
export class Secrets {
    private readonly path: string;

    constructor(folder: string) {
        this.path = join(folder, 'secrets.json');
    }

    private read(): Record<string, unknown> {
        const saved = readJson(this.path);
        return isFields(saved) ? saved : {};
    }

    /** `origin` binds the key to its server; it is not valid for any other. */
    async get(key: string, origin: string): Promise<string> {
        const entry = this.read()[key];
        if (!isFields(entry) || entry.origin !== origin || typeof entry.value !== 'string') return '';
        try {
            return (await safeStorage.decryptStringAsync(Buffer.from(entry.value, 'base64'))).result;
        } catch {
            return '';
        }
    }

    async set(key: string, origin: string, value: string): Promise<void> {
        if (!value) return this.remove(key);
        if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error(t.app.theKeychainIsNotReachable);
        const encrypted = (await safeStorage.encryptStringAsync(value)).toString('base64');
        writeJson(this.path, { ...this.read(), [key]: { origin, value: encrypted } });
    }

    prune(widgetIds: string[]): void {
        const saved = this.read();
        const kept = Object.fromEntries(Object.entries(saved).filter(([key]) => widgetIds.includes(key.split('/')[0] ?? '')));
        if (Object.keys(kept).length !== Object.keys(saved).length) writeJson(this.path, kept);
    }

    remove(key: string): void {
        const { [key]: old, ...others } = this.read();
        if (old !== undefined) writeJson(this.path, others);
    }
}
