/** Works at once, and at most once more per `every` for everything that comes in the meantime. */
export function throttle(work: () => void, every: number): () => void {
    let [isResting, isWanted] = [false, false];
    const call = (): void => {
        if (isResting) return void (isWanted = true);
        isResting = true;
        work();
        setTimeout(() => {
            isResting = false;
            if (!isWanted) return;
            isWanted = false;
            call();
        }, every).unref();
    };
    return call;
}
