/** Times synchronous work in milliseconds. The Script API has no `performance.now()`, so this uses `Date.now()`. */
export class Stopwatch {
    private readonly samples: number[] = [];

    /** Runs `fn`, records how long it took and returns its result. */
    measure<T>(fn: () => T): T {
        const start = Date.now();
        const result = fn();
        this.samples.push(Date.now() - start);
        return result;
    }

    get count(): number {
        return this.samples.length;
    }

    get last(): number {
        return this.samples[this.samples.length - 1] ?? 0;
    }

    get min(): number {
        return Math.min(...this.samples);
    }

    get max(): number {
        return Math.max(...this.samples);
    }

    get average(): number {
        return this.samples.reduce((sum, ms) => sum + ms, 0) / Math.max(this.samples.length, 1);
    }

    toString(): string {
        if (this.count === 1) {
            return `${this.last} ms`;
        }
        return `avg ${this.average.toFixed(1)} ms, min ${this.min} ms, max ${this.max} ms (${this.count} runs)`;
    }
}
