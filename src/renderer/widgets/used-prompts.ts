const KEY = 'prompts-used';

export function usedPrompts(): Record<string, number> {
    try {
        const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        return typeof saved === 'object' && saved !== null ? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, number] => typeof entry[1] === 'number')) : {};
    } catch {
        return {};
    }
}

export function rememberPrompt(key: string): void {
    localStorage.setItem(KEY, JSON.stringify({ ...usedPrompts(), [key]: Date.now() }));
}
