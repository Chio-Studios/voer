const MOST_KEPT = 20_000_000;

/** Keeps the latest answers. Without a connection they are what is left to look at. */
export class LastAnswers {
    private readonly answers = new Map<string, { value: unknown; size: number }>();
    private size = 0;
    private readonly most: number;

    constructor(most = MOST_KEPT) {
        this.most = most;
    }

    async ask<T>(key: string, isAway: () => boolean, load: () => Promise<T>): Promise<T> {
        try {
            const value = await load();
            this.keep(key, value);
            return value;
        } catch (error) {
            const last = this.answers.get(key);
            if (last && isAway()) return last.value as T;
            throw error;
        }
    }

    private keep(key: string, value: unknown): void {
        this.size -= this.answers.get(key)?.size ?? 0;
        this.answers.delete(key);
        const size = JSON.stringify(value).length;
        this.answers.set(key, { value, size });
        this.size += size;
        for (const [oldest, entry] of this.answers) {
            if (this.size <= this.most) return;
            this.answers.delete(oldest);
            this.size -= entry.size;
        }
    }
}
