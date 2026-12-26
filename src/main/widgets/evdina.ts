import { hostname } from 'node:os';
import type { EvdinaData, EvdinaProduct } from '../../shared/widgets.ts';
import { readRemote, webAddress } from './remote.ts';
import { isFields, textOf } from '../lib/fields.ts';
import { t } from '../../texts/index.ts';

const SCOPES = ['errors:read', 'tickets:read', 'feedback:read'];
const WEEK = 7 * 86_400_000;
const WAIT = 5 * 60_000;
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isFields) : []);

/** Encrypted only, except when developing on this computer. */
export function evdinaAddress(address: string): string {
    const url = webAddress(address);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error(t.computer.evdinaNeedsAnAddress);
    return url.origin;
}

/** Open errors of the last week, open tickets and feedback waiting for approval. */
export function readProduct(name: string, answers: { errors: unknown; tickets: unknown; feedback: unknown }, now = Date.now()): EvdinaProduct {
    return {
        name,
        errors: list(answers.errors).filter((entry) => Date.parse(textOf(entry.lastSeenAt)) >= now - WEEK).map((entry) => ({ title: textOf(entry.title), count: Number(entry.count) || 1, at: textOf(entry.lastSeenAt) })),
        tickets: list(answers.tickets).map((entry) => ({ title: textOf(entry.subject), at: textOf(entry.lastActivityAt) })),
        feedback: list(answers.feedback).filter((entry) => entry.moderation === 'pending').map((entry) => ({ title: textOf(entry.title), at: textOf(entry.createdAt) })),
    };
}

export async function readEvdina(address: string, token: string): Promise<EvdinaData> {
    const server = evdinaAddress(address);
    if (!token) return { state: 'login', products: [] };
    let isExpired = false;
    const get = async (path: string): Promise<unknown> => {
        const { status, text } = await readRemote(`${server}/api${path}`, { token });
        if (status === 401) isExpired = true;
        if (status >= 300) {
            if (status === 401) return [];
            throw new Error(t.computer.evdinaAnswersWith(status));
        }
        return JSON.parse(text);
    };
    const products = await Promise.all(
        list(await get('/products')).slice(0, 12).map(async (product) => {
            const path = `/products/${encodeURIComponent(textOf(product.id))}`;
            const [errors, tickets, feedback] = await Promise.all([get(`${path}/errors?state=open&hideTest=true`), get(`${path}/tickets?status=active`), get(`${path}/feedback?sort=top`)]);
            return readProduct(textOf(product.name), { errors, tickets, feedback });
        }),
    );
    if (isExpired) return { state: 'login', products: [] };
    return { state: 'on', products: products.map((product) => ({ ...product, tickets: product.tickets.slice(0, 50), errors: product.errors.slice(0, 50), feedback: product.feedback.slice(0, 50) })) };
}

/** Sign-in in the browser as with `gh auth login`, read only. The result is valid for 24 hours. */
export async function loginEvdina(address: string, open: (url: string) => Promise<void>): Promise<string> {
    const server = evdinaAddress(address);
    const post = async (path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> => {
        const { status, text } = await readRemote(`${server}/api/auth/device/${path}`, { method: 'POST', body });
        const data: unknown = text ? JSON.parse(text) : {};
        return { status, data: isFields(data) ? data : {} };
    };
    const started = await post('start', { clientName: t.computer.workspaceOn(hostname()), scopes: SCOPES });
    if (started.status !== 200) throw new Error(t.computer.evdinaRejectsTheSignIn(started.status));
    const { deviceCode, userCode } = started.data;
    await open(`${server}/device/${encodeURIComponent(textOf(userCode))}`);
    const until = Date.now() + Math.min(WAIT, (Number(started.data.expiresIn) || 300) * 1000);
    let pause = (Number(started.data.interval) || 5) * 1000;
    while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, pause));
        const { status, data } = await post('token', { deviceCode });
        if (status === 200 && textOf(data.accessToken)) return textOf(data.accessToken);
        if (status === 429 || data.error === 'slow_down') pause += 5000;
        else if (data.error === 'access_denied') throw new Error(t.computer.theSignInWasRejected);
        else if (data.error !== 'authorization_pending') throw new Error(t.computer.theSignInHasExpired);
    }
    throw new Error(t.computer.theSign);
}
