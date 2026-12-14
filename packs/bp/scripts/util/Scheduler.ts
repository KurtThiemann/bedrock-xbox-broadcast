import type { ScheduledTask } from "./ScheduledTask.ts";

/** Runs code later. Times are in milliseconds; implementations may round them. */
export interface Scheduler {
    /** Milliseconds since the Unix epoch. */
    now(): number;
    /** Resolves after at least `ms`. */
    delay(ms: number): Promise<void>;
    /** Runs `callback` once after at least `ms`. */
    timeout(callback: () => void, ms: number): ScheduledTask;
    /** Runs `callback` every `ms`, the first time after `ms`. */
    interval(callback: () => void, ms: number): ScheduledTask;
}
