import type { Credentials } from "../auth/Credentials.ts";
import type { Logger } from "../util/Logger.ts";
import type { ScheduledTask } from "../util/ScheduledTask.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import type { SerialQueue } from "../util/SerialQueue.ts";
import { PresenceClient } from "./PresenceClient.ts";

/** Keeps the account online in Minecraft, sending a heartbeat whenever the presence service asks for the next one. */
export class PresenceHeartbeat {
    private task?: ScheduledTask;
    private failing = false;

    constructor(
        private readonly client: PresenceClient,
        private readonly scheduler: Scheduler,
        private readonly queue: SerialQueue,
        private readonly credentials: () => Promise<Credentials>,
        private readonly logger: Logger,
    ) {}

    /** Sends the first heartbeat now (through the queue). Does nothing if it runs already. */
    start(): void {
        if (this.task === undefined) {
            this.schedule(0);
        }
    }

    stop(): void {
        this.task?.cancel();
        this.task = undefined;
    }

    private schedule(seconds: number): void {
        this.task = this.scheduler.timeout(() => void this.queue.run(() => this.beat()), seconds * 1000);
    }

    private async beat(): Promise<void> {
        if (this.task === undefined) {
            return;
        }
        let next = PresenceClient.DEFAULT_HEARTBEAT;
        try {
            const credentials = await this.credentials();
            next = await this.client.setActive(credentials.profile.xuid, credentials.getXboxLiveHeader());
            this.failing = false;
        } catch (error) {
            if (!this.failing) {
                this.logger.warn(`Couldn't update the online status, trying again in ${next} s`, error);
            }
            this.failing = true;
        }
        if (this.task !== undefined) {
            this.schedule(next);
        }
    }
}
