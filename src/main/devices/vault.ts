import { safeStorage } from 'electron';
import type { DeviceVault } from './DeviceStore.ts';

export const deviceVault: DeviceVault = {
    seal: async (text) => {
        if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('no keychain');
        return (await safeStorage.encryptStringAsync(text)).toString('base64');
    },
    open: async (sealed) => (await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))).result,
};
