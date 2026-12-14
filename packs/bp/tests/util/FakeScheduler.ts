import type { ScheduledTask } from "../../scripts/util/ScheduledTask.ts";
import type { Scheduler } from "../../scripts/util/Scheduler.ts";

/**
 * A virtual clock. `delay` moves it forward and resolves at once; timeouts and intervals run when the clock passes
 * them, through `delay` or `advance`.
 */
export class FakeScheduler implements Scheduler {
    private time: number;
    private readonly tasks: { at: number; every?: number; callback: () => void; cancelled: boolean }[] = [];
    /** Every delay requested, in order. */
    readonly delays: number[] = [];

    constructor(start = 1_800_000_000_000) {
        this.time = start;
    }

    now(): number {
        return this.time;
    }

    async delay(ms: number): Promise<void> {
        this.delays.push(ms);
        if (this.delays.length > 10_000) {
            throw new Error("FakeScheduler: over 10000 delays, probably an endless loop");
        }
        this.advance(ms);
    }

    timeout(callback: () => void, ms: number): ScheduledTask {
        return this.add({ at: this.time + ms, callback, cancelled: false });
    }

    interval(callback: () => void, ms: number): ScheduledTask {
        return this.add({ at: this.time + ms, every: ms, callback, cancelled: false });
    }

    /** Moves the clock forward, running what comes due on the way. */
    advance(ms: number): void {
        const end = this.time + ms;
        for (;;) {
            const due = this.tasks.filter((t) => !t.cancelled && t.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!due) {
                break;
            }
            this.time = Math.max(this.time, due.at);
            if (due.every !== undefined) {
                due.at += Math.max(1, due.every);
            } else {
                due.cancelled = true;
            }
            due.callback();
        }
        this.time = end;
    }

    private add(task: { at: number; every?: number; callback: () => void; cancelled: boolean }): ScheduledTask {
        this.tasks.push(task);
        return { cancel: () => (task.cancelled = true) };
    }
}
