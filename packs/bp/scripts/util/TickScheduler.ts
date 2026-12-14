import { system } from "@minecraft/server";
import type { ScheduledTask } from "./ScheduledTask.ts";
import type { Scheduler } from "./Scheduler.ts";

/**
 * Schedules on game ticks. A delay is rounded up to whole ticks of 50 ms, and runs late when the server lags.
 * Errors thrown by callbacks are logged, so one failing task doesn't break the others.
 */
export class TickScheduler implements Scheduler {
    static readonly MS_PER_TICK = 50;

    now(): number {
        return Date.now();
    }

    delay(ms: number): Promise<void> {
        return new Promise((resolve) => {
            this.timeout(resolve, ms);
        });
    }

    timeout(callback: () => void, ms: number): ScheduledTask {
        return this.track(system.runTimeout(() => TickScheduler.run(callback), TickScheduler.toTicks(ms)));
    }

    interval(callback: () => void, ms: number): ScheduledTask {
        return this.track(system.runInterval(() => TickScheduler.run(callback), Math.max(1, TickScheduler.toTicks(ms))));
    }

    /** Whole ticks, at least 0, rounded up. */
    static toTicks(ms: number): number {
        return Math.max(0, Math.ceil(ms / TickScheduler.MS_PER_TICK));
    }

    private track(id: number): ScheduledTask {
        return { cancel: () => system.clearRun(id) };
    }

    private static run(callback: () => void): void {
        try {
            callback();
        } catch (error) {
            // QuickJS's stack holds only the frames, not the message
            const detail = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ""}` : String(error);
            console.error(`[xbox-broadcast] Scheduled task failed: ${detail}`);
        }
    }
}
