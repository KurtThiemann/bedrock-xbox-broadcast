/** A pending timeout or interval. */
export interface ScheduledTask {
    /** Stops it. Does nothing if it already ran or was cancelled. */
    cancel(): void;
}
