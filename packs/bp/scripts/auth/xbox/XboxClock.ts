import type { Scheduler } from "../../util/Scheduler.ts";
import { Timestamps } from "../../util/Timestamps.ts";

/**
 * Xbox Live's idea of the time, for request signatures: the local clock, corrected by the `Date` header of Microsoft's
 * responses when the two differ by more than a few seconds.
 */
export class XboxClock {
    /** Smaller differences are noise: `Date` has whole seconds, and responses take time to arrive. */
    static readonly TOLERANCE_MS = 5000;

    private offset = 0;

    constructor(private readonly scheduler: Scheduler) {}

    now(): number {
        return this.scheduler.now() + this.offset;
    }

    getOffset(): number {
        return this.offset;
    }

    /** Takes the server time from a `Date` header. Ignores a missing or unreadable one. */
    observe(dateHeader: string | undefined): void {
        if (dateHeader === undefined) {
            return;
        }
        let serverTime: number;
        try {
            serverTime = Timestamps.parseHttpDate(dateHeader);
        } catch {
            return;
        }
        const difference = serverTime - this.scheduler.now();
        this.offset = Math.abs(difference) > XboxClock.TOLERANCE_MS ? difference : 0;
    }
}
