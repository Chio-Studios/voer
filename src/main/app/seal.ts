import { createPublicKey, verify } from 'node:crypto';
import { UPDATE_KEYS } from '../../shared/update-keys.ts';

/** What the seal of a release covers. The version is part of it, so an old file cannot be passed off as a new one. */
export interface Sealed {
    version: string;
    file: string;
    sha256: string;
}

/** `scripts/seal-update.mjs` signs exactly this. */
export const sealText = ({ version, file, sha256 }: Sealed) => `voer update 1\n${version}\n${file}\n${sha256}\n`;

/** Signed with a key that only the protected part of the release has. A checksum from the same page proves nothing. */
export function isSealed(content: Sealed, seal: string, keys: readonly string[] = UPDATE_KEYS): boolean {
    const text = seal.trim();
    if (!/^[A-Za-z0-9+/]{86}==$/.test(text)) return false;
    return keys.some((key) => {
        try {
            const known = createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });
            return known.asymmetricKeyType === 'ed25519' && verify(null, Buffer.from(sealText(content)), known, Buffer.from(text, 'base64'));
        } catch {
            return false;
        }
    });
}
