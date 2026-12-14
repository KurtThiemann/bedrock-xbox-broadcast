import type { ScheduledTask } from "../util/ScheduledTask.ts";
import { OfferSdp } from "./OfferSdp.ts";

/** An offer whose trickled candidates are still being collected. */
export class PendingOffer {
    private readonly candidates: string[] = [];
    private quietTimer?: ScheduledTask;
    private maxTimer?: ScheduledTask;

    constructor(
        /** The player's signaling ID */
        readonly sender: string,
        readonly connectionId: string,
        private readonly sdp: string,
    ) {}

    getCandidateCount(): number {
        return this.candidates.length;
    }

    addCandidate(candidate: string): void {
        this.candidates.push(candidate);
    }

    /** The offer with every candidate collected so far. */
    complete(): string {
        return OfferSdp.complete(this.sdp, this.candidates);
    }

    /** Replaces the quiet timer; the max timer is set once. */
    setTimers(quiet: ScheduledTask, max?: ScheduledTask): void {
        this.quietTimer?.cancel();
        this.quietTimer = quiet;
        if (max !== undefined) {
            this.maxTimer = max;
        }
    }

    cancel(): void {
        this.quietTimer?.cancel();
        this.maxTimer?.cancel();
    }
}
