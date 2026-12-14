/** Runs async tasks one at a time, in the order they were added. A failing task doesn't stop the ones after it. */
export class SerialQueue {
    private tail: Promise<unknown> = Promise.resolve();

    /** @returns The task's result, once it and everything before it ran */
    run<T>(task: () => Promise<T>): Promise<T> {
        const result = this.tail.then(task, task);
        this.tail = result.catch(() => undefined);
        return result;
    }

    /** Resolves once the queue is empty, including tasks added while waiting. */
    async idle(): Promise<void> {
        let tail: Promise<unknown>;
        do {
            tail = this.tail;
            await tail;
        } while (tail !== this.tail);
    }
}
