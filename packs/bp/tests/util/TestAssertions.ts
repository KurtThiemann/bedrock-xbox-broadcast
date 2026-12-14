import type { Test } from "@minecraft/server-gametest";

/** Assertions the GameTest API lacks, reported through a test. */
export class TestAssertions {
    constructor(private readonly test: Test) {}

    /** Fails unless `actual` and `expected` are equal as JSON. */
    equal(actual: unknown, expected: unknown, what: string): void {
        const a = JSON.stringify(actual);
        const e = JSON.stringify(expected);
        this.test.assert(a === e, `${what}: expected ${e}, got ${a}`);
    }

    /** Fails unless `fn` throws an instance of `type`. */
    throws(type: abstract new (...args: never[]) => Error, fn: () => unknown, what: string): void {
        try {
            fn();
        } catch (error) {
            this.test.assert(error instanceof type, `${what}: expected ${type.name}, got ${String(error)}`);
            return;
        }
        this.test.fail(`${what}: expected ${type.name}, but nothing was thrown`);
    }

    /** Fails unless `promise` rejects with an instance of `type`. */
    async rejects(type: abstract new (...args: never[]) => Error, promise: Promise<unknown>, what: string): Promise<void> {
        try {
            await promise;
        } catch (error) {
            this.test.assert(error instanceof type, `${what}: expected ${type.name}, got ${String(error)}`);
            return;
        }
        this.test.fail(`${what}: expected ${type.name}, but it resolved`);
    }
}
