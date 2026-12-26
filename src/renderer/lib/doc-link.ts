/** Where a link in a file leads: its folder and the path within, without the anchor. */
export function docTarget(from: string, link: string): string {
    const parts = link.startsWith('/') ? [] : from.split('/').slice(0, -1);
    for (const part of decodeURI(link.split('#')[0] ?? '').split('/')) {
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
    }
    return `/${parts.filter(Boolean).join('/')}`;
}
