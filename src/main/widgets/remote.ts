import { fullAddress } from '../../shared/address.ts';
import { t } from '../../texts/index.ts';

const TIMEOUT = 12_000;
const MOST = 3 * 1024 * 1024;

export function webAddress(text: string): URL {
    const address = text.trim();
    const full = fullAddress(address);
    if (!address || !URL.canParse(full)) throw new Error(t.computer.thisIsNotAWeb);
    return new URL(full);
}

/** Fetches a foreign address. With a key it follows no redirect, otherwise the key ends up elsewhere. */
export async function readRemote(address: string, { token = '', method = 'GET', body }: { token?: string; method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<{ status: number; text: string }> {
    const response = await fetch(webAddress(address), {
        method,
        redirect: token ? 'manual' : 'follow',
        signal: AbortSignal.timeout(TIMEOUT),
        headers: { accept: 'application/json, text/html;q=0.8', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (response.body) {
        for await (const chunk of response.body) {
            size += chunk.byteLength;
            if (size > MOST) throw new Error(t.computer.theAnswerIsTooLarge);
            chunks.push(chunk);
        }
    }
    return { status: response.status, text: Buffer.concat(chunks).toString('utf8') };
}

export async function readRemoteJson(address: string, options: { token?: string } = {}): Promise<unknown> {
    const { status, text } = await readRemote(address, options);
    if (status >= 300) throw new Error(status === 401 || status === 403 ? t.computer.noAccessIsAKey(status) : t.computer.theAddressAnswersWith(status));
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(t.computer.theAnswerIsNotJson);
    }
}

/** Follows a path such as `data.entries[0].amount`. */
export function pick(value: unknown, path: string): unknown {
    const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.').map((key) => key.trim()).filter(Boolean);
    return keys.reduce<unknown>((current, key) => (typeof current === 'object' && current !== null && Object.hasOwn(current, key) ? (current as Record<string, unknown>)[key] : undefined), value);
}
