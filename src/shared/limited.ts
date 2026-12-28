/** Lets at most so many tasks run at the same time, the others wait in their order. */
export function limited(most: number): <T>(work: () => Promise<T>) => Promise<T> {
    let running = 0;
    const queue: (() => void)[] = [];
    return async (work) => {
        if (running >= most) await new Promise<void>((resolve) => queue.push(resolve));
        else running++;
        try {
            return await work();
        } finally {
            const next = queue.shift();
            if (next) next();
            else running--;
        }
    };
}
