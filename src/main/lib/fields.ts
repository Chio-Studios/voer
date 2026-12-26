export type Fields = Record<string, unknown>;

export function isFields(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const textOf = (value: unknown) => (typeof value === 'string' ? value : '');
